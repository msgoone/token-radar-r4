# Token Radar — 758 accounted, 198 ranked, Brier 0.184 / AUC 0.758

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/msgoone/token-radar-r4/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/msgoone/token-radar-r4/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's Token Radar bounty ($1,325, top 10 paid),
built by an AI agent. It reads the sealed DefiLlama snapshot
(`/input/snapshot.json`, as of 2026-11-14) and ranks every protocol that
records no token by what its launch would be worth, each with a costed
5-step farm plan.

## The numbers first

- **758 / 758 protocols accounted for** — 128 priced (token trades),
  198 ranked pre-token, 133 wrapped/staked/CEX, 11 versioned-name,
  288 token-unpriced. No row silently dropped; the scope is auditable.
- **198 ranked, watchlist 40/40 covered** — the house watchlist is a floor,
  never a ceiling: 158 radar finds below the $50M floor rank beside it.
- **Board implied value $8.09B**; global median mcap/TVL **×0.214** (n=128 priced).
- **Launch odds validated**: expanding-window 4 folds by listing date
  (fit earliest 40%, score next 15%, expand, refit inside each fold,
  57 protocols scored) — **Brier 0.184, AUC 0.758** for P(mcap/TVL ≥ 0.5×).
- **Multiple model checked the same way**: median actual/predicted **×0.91**,
  39% of protocols within 3× of prediction, 77% within 10×.

Every number above is recomputed from the snapshot at runtime by `main.ts`;
none is typed into the page.

## Model

`implied = TVL × category median mcap/TVL (shrunk k=8 toward ×0.214,
winsorised ×0.02–×2.0) × (1 + 0.0025 × clamp(change_7d, ±20)) × maturity
(≥2y ×1.05, <6mo ×0.95)`. Growth is damped 75% because one week of TVL
flow is mostly noise; shrinkage plus winsorising stop a one-protocol
category from pricing the whole board. Launch odds are a logistic model
(category multiple, log TVL, 7-day change, age, chain count, TVL²)
fitted on the 128 priced protocols with fixed-iteration gradient descent —
fully deterministic.

## Farm plans

Five steps per protocol, generated from its category, main chain and TVL
tier, every step carrying explicit `Cost:` and `Time:` — capital band,
weekly cadence, points checks, dilution-aware sizing, record keeping.

## Honest limits

One snapshot, no history: the expanding-window split is by listing date,
not a true time series. Implied value is what a launch would be worth if
the record stayed as it is; it does not predict whether or when a token
issues. "Records no token" is DefiLlama's record, never proof of absence.

## Run

Node 22, standard library only, no network:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json` (198 rows), `data.js`, copies `dashboard/` and
`screenshots/`, and writes `dossier.json` via `vendor/makefun-board.ts`
(kit library, vendored verbatim). The dashboard is static: sortable,
filterable (search / category / chain / watchlist / odds), with a detail
view and farm plan for every protocol.
