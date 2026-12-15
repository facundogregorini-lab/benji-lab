# Benji — autonomous research engine

Use **Benji** as the product and researcher name. Existing legacy benchy paths and database identifiers remain unchanged for compatibility.

## Increment 1 (offline only)
The deterministic strategy-experiment module accepts an allowlisted structured hypothesis, a frozen daily date window and a cost assumption. Supports buy-and-hold, moving-average trend, momentum and mean reversion (long/cash only). Uses prior closes and next-open fills. Returns experiment/data hashes, costs, fills and risk metrics; caps batches at 100 and rejects duplicate specs. No model calls, database access, credentials, scheduled jobs or production changes.

The caller must provide audited adjusted prices with consistent open/close adjustments, an exchange calendar and verified completeness. The runner does not prove data quality, timestamp availability, trading-calendar completeness, or independent holdout status. Cash earns zero, shares are fractional, costs are illustrative; no shorting, market impact, bid/ask or financing. No automatic ranking or promotion. All results are exploratory.

## Next gates
1. Verify research archive migration and quota headroom; use a local/offline runner with point-in-time data and a dataset manifest. Never pull historical bulk data from production while admission is blocked.
2. Persist immutable hypothesis, data and result IDs; record failed runs, costs, selection history and evidence. Reuse prior John ablations rather than claiming independent evidence.
3. Add calendar and data validation, walk-forward splits, costs/exposure-matched controls, multiple-testing correction, and sealed prospective evaluation. Freeze specs before independent data arrives.
4. Connect Benji to a constrained proposal schema, deterministic execution queue and budget admission. Proposed incremental cap USD 5–10/month, within existing shared budget, not additive without approval. No paid calls or cron enablement in this increment.
5. Add shadow paper candidates and human review for promotion. Keep existing agents unchanged. Qlib integration is contingent on verified data and isolated compute; not required by this initial module.
