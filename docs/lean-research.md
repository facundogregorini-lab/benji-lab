# Benji lean research architecture

## Operational policy
- Preserve Neon Free, production agents, orders, live portfolios and supervisor schedule.
- Bulk historical acquisition and decade replays are disabled by default in production. The obsolete history cron is removed; no replacement cloud job.
- Keep original historical tables immutable. No deletion or quota bypass. Never publish licensed market data or credentials in Git.
- The account already exceeded its monthly 5 GB transfer allowance. Confirm remaining quota in the Neon console before any export; the export script's cap is an estimate, not a provider-enforced network quota.

## Local workflow (after quota is available)
Use a read-only role in Neon. Supply its connection URL locally via BENJI_RESEARCH_DATABASE_URL in an untracked .env.local file. Do not paste credentials into chat or commit them.

Metadata only, no bulk payload:
```bash
node --env-file-if-exists=.env.local --import tsx scripts/export-research.ts
```
Explicit bounded export (one dataset, 25 MB estimated allowance per invocation; resume checks verified local files):
```bash
node --env-file-if-exists=.env.local --import tsx scripts/export-research.ts --export --confirm-transfer --dataset sp500_daily_10y_v2 --max-mb 25
```
Run separately for SEC or full OHLCV only if quota allows. Source data stays in Neon. The per-chunk files contain exact database JSON, compressed locally, with source provenance, SHA256 and counts. Transfer cost is incurred before local compression.

After an export:
```bash
python3 -m venv ~/benji-research/venv
source ~/benji-research/venv/bin/activate
pip install duckdb
python scripts/research-parquet.py --dataset sp500_daily_10y_v2
```
The converter validates source hashes and row counts and preserves raw vs adjusted prices; SEC nested fact provenance stays in JSON fields. A partial manifest is not proof of full data coverage. Keep private, respect Alpaca data terms. Query Parquet locally with DuckDB; Qlib adapters and independent backtest equivalence still require implementation and validation. No R2 account or paid service is required. Optional private object storage can be evaluated later, subject to quota, rights and access.

## Safety
Production continues to use Neon for operational data. Keep audit metadata, completed result summaries and immutable evidence; do not move operational orders or credentials into research exports. No bulk export was performed as part of this change.
