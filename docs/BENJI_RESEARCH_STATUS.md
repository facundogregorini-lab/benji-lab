# Benji research integration — execution gates

## Code and infrastructure
- Offline experiment engine, hypothesis catalog, chronological evaluation, journal and future-sample protocol.
- Research-only migration 002 creates durable family, job, finding and shadow tables. Queue CLI uses only a separate verified research endpoint, no production reads. Explicit operator commands; no schedules.
- Durable candidate registration and completed-window review; only human review, no broker.
- Separate block bootstrap, fixed exposure diagnostic, fixed-weight portfolio diagnostic and family correction. These are not complete cost-matched portfolio execution or Deflated Sharpe.
- Model proposal contract, bounded evidence and fail-closed reservation adapter. Actual Sol/Astra shared-ledger/provider adapter still required; no billable submission.
- Local Qlib Ridge rank-IC diagnostic, conditional on an audited binary provider and point-in-time membership. No verified provider, no real-data execution, no Alpha158 or Qlib execution engine claim.

## Current blocker observed Dec 15
Production project reported 5,404,213,704 transfer bytes, over the conservative 5 GB engineering ceiling. Research project has 12 inventoried datasets and zero verified datasets/chunks/objects at check. Do not bypass quota admission. Research SQL schema migration may be applied independently; no historical payloads should be copied from production while blocked.

## Manual execution (only after independent data verification)
```sh
node --env-file=.env.local --import tsx scripts/benji-research-db.ts enqueue dataset.json plan.json
node --env-file=.env.local --import tsx scripts/benji-research-db.ts work dataset.json 10
node --env-file=.env.local --import tsx scripts/benji-research-db.ts summary FAMILY_ID
node --env-file=.env.local --import tsx scripts/benji-research-db.ts freeze FAMILY_ID HYPOTHESIS_ID future-sessions.json
node --env-file=.env.local --import tsx scripts/benji-research-db.ts observe CANDIDATE_ID updated-dataset.json
```
For Qlib install reviewed, pinned dependencies in an isolated environment; use Microsoft Qlib's matching dump_bin.py for verified full adjusted OHLCV and real adjustment factors. No fabricated values, current constituent substitutions, or unaudited downloads. Supply a local binary-provider checksum manifest with point-in-time date/symbol membership. Run scripts/qlib-research.py with explicit dates and paths. No Qlib run until provider is verified.

Remaining work: end-to-end worker smoke test with audited data, complete provider conversion and Qlib validation, shared cost admission plus actual model adapters, broader walk-forward and multiple-family statistical controls, realistic and aligned paper execution for existing agents, full meta-portfolio. Do not call research system complete or promote candidates automatically.
