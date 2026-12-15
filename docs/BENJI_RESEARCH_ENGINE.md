# Benji — autonomous research engine

Use **Benji** as product and researcher name. Existing legacy benchy paths and database identifiers remain unchanged for compatibility.

## Offline increments
- Deterministic long/cash daily simulator with prior-close signals, next-open execution, illustrative fees and frozen hashes.
- Allowlisted trend, momentum, reversal and regime-switch candidates. Forty fixed starting variants; accepts bounded structured proposals with a rationale (no generated executable code).
- Chronologically separated development, validation and observed windows, cost stress, buy-and-hold control, Newey-West and within-batch Holm tests. All historical results remain exploratory. Candidate shortlist based only on validation, never observed window.
- Append-only-by-convention local journal, checksums, replayable manifests, failed hypothesis records, no duplicate hypotheses for the same symbol/data/plan. No claim of tamper-proof storage.
- Explicit future-session registration and evaluation; missing or incomplete calendar blocks review. Human review only, no promotion or order submission.

CLI examples (local audited files outside Git, no broker/API keys):
```sh
node --import tsx scripts/benji-research.ts cycle ~/benji-research/journal dataset.json plan.json
node --import tsx scripts/benji-research.ts cycle ~/benji-research/journal dataset.json plan.json proposals.json
node --import tsx scripts/benji-research.ts freeze ~/benji-research/journal REPORT_ID HYPOTHESIS_ID future-sessions.json
node --import tsx scripts/benji-research.ts observe ~/benji-research/journal CANDIDATE_ID updated-dataset.json
```
Dataset: symbol, source, adjustment:"all", bars [{date,open,close}], expectedSessions [ISO dates], sha256 of JSON.stringify of normalized bars in that order. Calendar and prices must come from independently audited data, not generated from bars alone. Plan: development/validation/observed {start,end}, costBps, stressBps, maxCandidates. Windows each at least 60 sessions. Provide enough pre-window warmup for every hypothesis. Proposals: [{strategy,reason}], see StrategySpec. Journal is single-operator, no concurrent scheduling.

## Limits and production gates
No paid model calls, database access, scheduled jobs, orders or deployment changes in this increment. Existing John variants and allocation research remain unchanged. No evidence of alpha: static control is not risk/exposure matched, family correction is batch-local, no independent timestamps, no intraday or short execution, no corporate-action or point-in-time audit beyond caller manifest, no realistic execution model. Cash yields zero. No automatic ranking across batches or promotion. Synthetic tests establish code behavior, not market performance.

1. Verify research archive migration, quota headroom, calendar/data provenance and isolated compute. Never read bulk production history when admission is blocked. Connect DuckDB/Parquet and Qlib only after data validation; Qlib integration not complete.
2. Connect research-only durable database and bounded worker queue (transactional deduplication, reservations, concurrent lease, journal reconciliation). This local journal is a precursor, not a production database.
3. Add matched exposure controls, walk-forward/blocked bootstrap, Deflated Sharpe and correction over the complete research history; independent sealed prospective family and power.
4. Connect Sol/Astra proposal and review under existing shared budget, cap USD 5–10/month subject to actual admission. Use prior failures and results as context. No paid calls or automatic cron enablement until verified.
5. Run prospective shadow candidates with identical paper execution conditions, evaluate against existing John and passive control. Extend to Buffy/Cliff/Ed, add risk-bounded portfolio meta-research only after validation. No real-money trading or automatic production promotion.
