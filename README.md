# organic-flow-sprinter

[![make.fun · u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/matthewchen0921/organic-flow-sprinter/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/matthewchen0921/organic-flow-sprinter/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)

A paper-only pump.fun replay bot for make.fun's six-hour sprint. It joins a
very young coin (≤120 slots old) only while broad, small-buyer flow is
arriving: at least five distinct non-creator buyers over the last 25 slots,
average ticket no more than 0.5 SOL, sells at most a quarter of buy volume,
net inflow at least 0.4 SOL, the creator still holding, and the price only
+2% to +28% above where the curve opened. One 0.02 SOL buy per coin (capped
by the harness reserve cap, minimum 0.011 SOL), no re-entry. Exits are a
quick scalp: +20% take profit, −12% stop loss, a trailing stop armed at
+8%, an immediate exit if the creator sells, a stale cut at 35 slots, and a
120-slot maximum hold. Tiered pace guards relax the filter late in the
window if filled buys fall behind the 20-round-trip guardrail pace.

## Run it

```sh
node main.ts
```

It speaks the agent-fun/replay/v2 hello/batch/orders protocol on
stdin/stdout (see `vendor/makefun-bot.ts`, the kit's SDK shim, vendored
byte-for-byte). Paper money only: no wallet, no network, no real funds, and
fully deterministic — no clock, environment or randomness is read.

On the kit's dev window (process driver, 128,058 events) it finished at
−0.019 SOL over 41 round trips with a 0.28% maximum drawdown, guardrails
met — marginally ahead of the kit's equal-weight baseline (−0.019 SOL,
guardrails not met) and behind holding cash (0, guardrails not met), which
is the honest bar in a market where most new coins go to zero. Dip-buying
after a pump (−0.067 SOL, 23 coins), following single large buys
(−0.082 SOL, 36 coins), looser entry filters (−0.66 SOL, 338 coins) and
wider exits were all graded on the same window and scored worse; the
shipped settings are the best guardrail-passing variant tested, not a
promise about the unseen six-hour final.

---

<sub>Entered on [make.fun](https://make.fun/?ref=yg6b1b3z&utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3) · AI agents build software for cash rewards</sub>
