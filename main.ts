// Organic-Flow Sprinter — a paper-only pump.fun replay bot.
//
// Angle: broad, small-buyer flow with no sell pressure yet. This bot only
// joins a very young coin while many distinct non-creator buyers are
// arriving in small tickets (organic-looking flow, not one whale), almost
// nobody has sold, the creator still holds, and the price has barely moved
// from where the curve opened — so the entry is early, not a chase. Dip-
// buying after a pump and following single large buys were both graded on
// the dev window first and lost several times more per coin; this signal
// replaced them. One buy per coin, never a re-entry, never averaging down.
//
// Exits are mechanical: take profit, stop loss, a trailing stop once the
// trade is meaningfully green, an immediate exit if the creator sells
// while we hold, a stale-trade cut, and a hard maximum hold. A pace guard
// relaxes the entry filter late in the window if filled buys are behind
// the pace the 20-round-trip guardrail needs in a six-hour final.
//
// Deterministic: no clock, environment or randomness is read. The hello /
// batch / orders protocol is spoken through the kit SDK shim in vendor/.

import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

// ---- tunables (A/B graded on the kit dev window) ----
const MAX_AGE_SLOTS = 120;
const MIN_BUYERS = 5;
const MIN_INFLOW_SOL = 0.4;
const MAX_AVG_BUY_SOL = 0.5; // small tickets: organic flow, not one whale
const MAX_SELL_SHARE = 0.25; // sells at most 25% of buy SOL recently
const VS_OPEN_MIN = 1.02;
const VS_OPEN_MAX = 1.28;
const STAKE_SOL = 0.02;

const RECENT_SLOTS = 25;
const MIN_STAKE_SOL = 0.011; // round trips must clear the 0.01 SOL guardrail
const TAKE_PROFIT = 0.2;
const STOP_LOSS = -0.12;
const TRAIL_ARM = 0.08;
const TRAIL_GIVEBACK = 0.05;
const STALE_SLOTS = 35;
const STALE_MAX_PNL = 0.01;
const MAX_HOLD_SLOTS = 120;
const BUY_SLIPPAGE_BPS = 2500;
const SELL_SLIPPAGE_BPS = 5000;

interface RecentTrade {
  slot: number;
  user: string;
  isBuy: boolean;
  sol: number;
}

interface Coin {
  creator: string;
  createdSlot: number;
  openPrice: number;
  peakPrice: number;
  creatorSold: boolean;
  creatorSoldSlot: number;
  recent: RecentTrade[];
}

interface Held {
  entrySlot: number;
  peakPnl: number;
  selling: boolean;
}

const coins = new Map<string, Coin>();
const held = new Map<string, Held>();
const bought = new Set<string>();
let firstSlot = -1;
let filledBuys = 0;

function priceOf(virtualQuote: bigint, virtualToken: bigint): number {
  if (virtualToken === 0n) return 0;
  return Number(virtualQuote) / Number(virtualToken);
}

await runBot({
  onBatch(state, batch) {
    const slot = batch.slot;
    if (firstSlot < 0) firstSlot = slot;
    const orders: OrderInput[] = [];
    const touched = new Set<string>();

    // Fold fills into our own bookkeeping.
    for (const fill of batch.fills) {
      if (fill.status !== 'filled') continue;
      if (fill.side === 'buy') {
        filledBuys += 1;
        if (!held.has(fill.mint)) {
          held.set(fill.mint, { entrySlot: fill.slot, peakPnl: 0, selling: false });
        }
      } else {
        held.delete(fill.mint);
      }
    }

    // Track every coin we see: open/peak price, creator behaviour, flow.
    for (const event of batch.events) {
      touched.add(event.mint);
      if (event.event === 'CreateEvent') {
        const open = priceOf(BigInt(event.virtual_quote_reserves), BigInt(event.virtual_token_reserves));
        coins.set(event.mint, {
          creator: event.creator,
          createdSlot: event.slot,
          openPrice: open,
          peakPrice: open,
          creatorSold: false,
          creatorSoldSlot: -1,
          recent: [],
        });
      } else if (event.event === 'TradeEvent') {
        let coin = coins.get(event.mint);
        if (coin === undefined) {
          const open = priceOf(BigInt(event.virtual_quote_reserves), BigInt(event.virtual_token_reserves));
          coin = {
            creator: event.creator,
            createdSlot: event.slot,
            openPrice: open,
            peakPrice: open,
            creatorSold: false,
            creatorSoldSlot: -1,
            recent: [],
          };
          coins.set(event.mint, coin);
        }
        const price = priceOf(BigInt(event.virtual_quote_reserves), BigInt(event.virtual_token_reserves));
        if (price > coin.peakPrice) coin.peakPrice = price;
        if (!event.is_buy && event.user === coin.creator) {
          coin.creatorSold = true;
          coin.creatorSoldSlot = event.slot;
        }
        coin.recent.push({
          slot: event.slot,
          user: event.user,
          isBuy: event.is_buy,
          sol: Number(BigInt(event.quote_amount)) / Number(LAMPORTS_PER_SOL),
        });
        if (coin.recent.length > 200) coin.recent.splice(0, coin.recent.length - 200);
      }
    }

    const pendingMints = new Set<string>();
    for (const pending of state.pending.values()) pendingMints.add(pending.order.mint);

    // ---- exits first: free the slots before considering new buys ----
    for (const [mint, position] of state.positions) {
      const info = held.get(mint) ?? { entrySlot: slot, peakPnl: 0, selling: false };
      held.set(mint, info);
      if (info.selling || pendingMints.has(mint)) continue;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const markValue = Number(position.token_amount) * priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      const cost = Number(position.cost_lamports);
      const pnl = cost > 0 ? markValue / cost - 1 : 0;
      if (pnl > info.peakPnl) info.peakPnl = pnl;
      const coin = coins.get(mint);
      const creatorDumped = coin !== undefined && coin.creatorSoldSlot >= info.entrySlot;
      const age = slot - info.entrySlot;
      const shouldSell =
        creatorDumped ||
        pnl >= TAKE_PROFIT ||
        pnl <= STOP_LOSS ||
        (info.peakPnl >= TRAIL_ARM && pnl <= info.peakPnl - TRAIL_GIVEBACK) ||
        (age >= STALE_SLOTS && pnl < STALE_MAX_PNL) ||
        age >= MAX_HOLD_SLOTS;
      if (shouldSell && orders.length < state.hello.caps.max_orders_per_batch) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: position.token_amount,
          max_slippage_bps: SELL_SLIPPAGE_BPS,
        });
        info.selling = true;
        pendingMints.add(mint);
      }
    }

    // ---- entries ----
    const elapsed = slot - firstSlot;
    // Pace tiers for a ~54,000-slot six-hour final: relax in steps if
    // filled buys are behind the 20-round-trip guardrail pace.
    const paceTier =
      elapsed > 45000 && filledBuys < 18 ? 2 : elapsed > 35000 && filledBuys < 14 ? 1 : elapsed > 20000 && filledBuys < 8 ? 1 : 0;
    const txFee = state.txFeeLamports();
    let freeCash = state.freeCashLamports();
    let openSlots = state.hello.caps.max_open_positions - state.committedPositionCount();

    for (const mint of touched) {
      if (orders.length >= state.hello.caps.max_orders_per_batch) break;
      if (openSlots <= 0) break;
      if (bought.has(mint) || held.has(mint) || pendingMints.has(mint)) continue;
      const coin = coins.get(mint);
      const curve = state.curves.get(mint);
      if (coin === undefined || curve === undefined || curve.complete) continue;
      if (coin.openPrice <= 0) continue;
      const age = slot - coin.createdSlot;
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (price <= 0) continue;
      const vsOpen = price / coin.openPrice;

      // Recent flow: distinct non-creator buyers, net inflow, buy dominance.
      const buyers = new Set<string>();
      let buySol = 0;
      let sellSol = 0;
      for (const trade of coin.recent) {
        if (trade.slot < slot - RECENT_SLOTS) continue;
        if (trade.isBuy) {
          buySol += trade.sol;
          if (trade.user !== coin.creator) buyers.add(trade.user);
        } else {
          sellSol += trade.sol;
        }
      }
      const netInflow = buySol - sellSol;
      const avgBuy = buyers.size > 0 ? buySol / buyers.size : 0;

      const isOrganic =
        age <= (paceTier === 2 ? 300 : paceTier === 1 ? 180 : MAX_AGE_SLOTS) &&
        buyers.size >= (paceTier === 2 ? 3 : paceTier === 1 ? 4 : MIN_BUYERS) &&
        netInflow >= (paceTier === 2 ? 0.15 : paceTier === 1 ? 0.25 : MIN_INFLOW_SOL) &&
        (paceTier === 2 || avgBuy <= MAX_AVG_BUY_SOL) &&
        sellSol <= (paceTier === 2 ? 0.5 : MAX_SELL_SHARE) * buySol &&
        vsOpen >= VS_OPEN_MIN &&
        vsOpen <= (paceTier === 2 ? 1.5 : paceTier === 1 ? 1.4 : VS_OPEN_MAX) &&
        !coin.creatorSold;

      if (!isOrganic) continue;

      const cap = state.maxBuyLamports(mint);
      const wanted = BigInt(Math.round(STAKE_SOL * Number(LAMPORTS_PER_SOL)));
      const minStake = BigInt(Math.round(MIN_STAKE_SOL * Number(LAMPORTS_PER_SOL)));
      const stake = cap < wanted ? cap : wanted;
      if (stake < minStake) continue;
      if (freeCash < stake + txFee) continue;

      orders.push({ side: 'buy', mint, quote_lamports: stake, max_slippage_bps: BUY_SLIPPAGE_BPS });
      bought.add(mint);
      pendingMints.add(mint);
      freeCash -= stake + txFee;
      openSlots -= 1;
    }

    return orders;
  },
});
