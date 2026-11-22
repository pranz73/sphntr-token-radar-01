# sphntr-token-radar-01

[![make.fun competition](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) [![Rank](https://make.fun/badge/token-radar-01/pranz73/sphntr-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) [![Reward](https://make.fun/badge/token-radar-01/pranz73/sphntr-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

## Description

Token Radar ranks every pre-token protocol in the sealed DefiLlama snapshot by implied value. It covers all 40 watchlist protocols and the early rows below the watchlist floor, while setting protocols with live tokens aside.

Version 6 estimates value from TVL and eight factors. Category multiples are shrunk medians of the snapshot's own live market-cap-to-TVL ratios, with shrinkage that depends on how many live comparables the category has. Momentum is asymmetric and now RELATIVE: a row's 7-day change is measured against its own category's median change among live-token comparables, so a protocol growing faster than its category peers earns the reward even in a cold category, and each row carries a momentum tier from that relative move; extreme weekly moves are winsorized against their own category so one freak week cannot dominate a row. A category-breadth factor follows the share of the category's live-token comparables whose 7-day change is positive, rewarding categories where growth is broad rather than carried by a single outlier. A category-heat factor follows the median 7-day change of the category's live-token comparables. A maturity factor reflects protocol age, and the chain factor rewards TVL spread across several chains rather than piled on one. A stability factor discounts rows whose weekly move is extreme in either direction, giving a risk-adjusted implied value beside the headline figure, and a downside-adjusted value discounts further by risk rating and stability band. A 0–100 conviction score measures how complete the snapshot evidence is for each row, folding in the stability band, chain concentration, category standing, risk rating, category breadth and relative momentum. Every row shows its multipliers and a six-step farm plan with estimated costs and times, plus value-density (implied value per dollar farmed) and value per farm-hour figures. Each row carries its implied-value percentile and rank within its own category, a 0–100 Farm Score combining conviction with value per farm-hour, and a three-level risk rating (Measured, Guarded, Elevated) built from conviction, winsorize clipping, chain concentration and stability.

The dashboard includes the ranked board, searchable and sortable rows, category, chain, watchlist and risk filters, momentum, conviction, Farm Score, category-percentile, risk, value-density, risk-adjusted value, downside-adjusted value and value-per-farm-hour columns, a Top Picks strip ranked by Farm Score, a Hidden Gems strip of the best Farm Scores outside the top 20 by implied value, a best-per-category strip, a category reference strip with heat and breadth, protocol detail drawers with score and value calculations, and a separate view of live-token protocols.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/kit/snapshot.json
```

Requires Node 22 or later and uses the standard library only. The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/`, and `dossier.json` into the output directory.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
