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


## Cloud-only transition (2026-12-14)
- Production remains the original Vercel-managed Neon Free project. No existing data, branch, role, or production URL is removed or replaced.
- A separate research project is required; provisioning directly through Neon was rejected because the organization is Vercel-managed. Provision the separate Free resource from Vercel Storage / Marketplace, without linking or overwriting DATABASE_URL.
- The server-side RESEARCH_DATABASE_URL connection is independent and has no fallback to the production connection. It is a foundation, not an active migration or a completed DuckDB/Qlib integration.
- Historical workloads in production are disabled by default. The guard also requires recent actual usage and less than 70% usage before any explicit temporary production opt-in. It does not interrupt paper decisions, order reconciliation, Benji audits, or prospective research evidence. Historical comparisons already recorded remain available.
- Set NEON_USAGE_API_KEY privately in the server environment with the least available read access to the intended project; never expose it to the browser or commit it. Until telemetry is configured, the dashboard reports unknown and historical processing fails closed. NEON_PRODUCTION_PROJECT_ID identifies production. No synthetic usage counters are displayed.
- Conservative engineering thresholds use 5 billion transfer bytes and 100 compute-unit hours, rather than assuming the provider's displayed GB/GiB convention. Storage is not currently obtained by this API reader; it must be checked in Neon before migration. API polling is cached for 15 minutes. This is a preventive admission control, not a provider-enforced spending cap.
- No bulk extraction before a fresh measurement confirms headroom. Use bounded chunk batches, exact source/destination counts, checksums and idempotent resumable checkpoints. Cloud object storage and a suitable compute runner must be verified before moving data; do not use public buckets, Git source files or CI artifacts as a permanent market-data archive. Never delete original research data without an independently verified migration and explicit approval.


### Research provisioned (2026-12-14)
- Vercel Marketplace provisioned `benji-research` (`proud-mode-49586991`), Neon Free, US East; main branch `br-cool-bar-am13en6k`, database `neondb`.
- The sensitive `RESEARCH_DATABASE_URL` variable exists in Production and Preview. No values were retrieved. Production `DATABASE_URL` is unchanged by this work.
- Applied `db/research/001_initial.sql` transactionally to research only. Verified the ten tables, the identity marker, and absence of that marker in production. The server connection checks both endpoint and marker before returning the research pool.
- Seeded the inventory from metadata only: 12 datasets, 3,013 chunks, 7,900,953 recorded observations (including overlap between dataset versions). No historical payloads copied, no object uploaded, no production data deleted.
- S3 credentials are present by name, but bucket listing is empty. Object storage read/write and application-level connection tests remain pending. No runtime jobs use the research pool yet. Keep bulk historical work blocked until both quotas and a resumable migration are verified.


### Guarded cloud migration
- Private research bucket `benji-research-archive` provisioned, no objects uploaded.
- Existing weekday research cron may run a bounded copy only when BENJI_RESEARCH_MIGRATION_ENABLED=true, both projects have fresh usage below 70%, and the budget allows it. Default false; missing NEON_USAGE_API_KEY blocks all copies. The cron does not perform historical computation. No new cron service or subscription.
- One admission per UTC day, at most 20 chunks and 10 MB **estimated transfer** (including conservative framing, not an exact provider meter). Durable batch record before reading payloads, per-chunk atomic insert and checksum verification, no overwrite of existing source or destination payloads. A stranded running batch blocks subsequent work until reconciled. Source manifest count, observations, and digest must match the target before dataset status can become verified. If the source changes, stop; investigate rather than silently updating inventory.
- Dashboard shows separate provider usage (only if available), actual research connection and verified counts. Preview-only health probe is minimal and read-only, relies on enabled Vercel preview protection; production returns 404.
- Storage and Vercel/CI billing headroom must be verified before any bulk export or archive conversion. DuckDB conversion and Qlib execution in a cloud runner remain a separate step after data copy and budget verification. The private bucket is not evidence of a completed archive or S3 application read/write test.


### Free-plan telemetry
- Use GET /api/v2/projects/{project_id} for both projects, never /consumption_history/v2/projects (paid-plan history).
- Neon documents the project fields as approximate cumulative current-period counters; updates every 15 minutes may take up to one hour to become visible. They are not invoice-grade or combined S3/functions egress meters. See https://neon.com/docs/guides/consumption-limits.
- Validate exact project ID, nonnegative safe-integer counters and an active provider period. Failed HTTP requests, missing fields, or expired periods fail closed. Use fresh uncached project reads before admission; conservative 70% cutoff and daily batch cap accommodate meter lag, but do not guarantee exact spend or total all-service traffic.
- NEON_USAGE_API_KEY is server-only and must never be logged or returned. The current organization-admin key is more privileged than needed: rotate to narrower read access when supported. No API key value is retrieved during verification.
- Keep BENJI_RESEARCH_MIGRATION_ENABLED=false until source quota and runner budget are safe. Protected Preview probe verifies both API reads, not migration or S3.
