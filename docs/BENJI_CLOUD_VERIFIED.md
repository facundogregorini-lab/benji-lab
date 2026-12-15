# Benji cloud research verification — 2026-12-15

## Confirmed in isolated Preview / Neon Research
- Direct Alpaca SIP adjusted SPY dataset, calendar matched: 2,751 sessions, Jan 4 2016 to Dec 10 2026.
- Private Neon object storage, one 32,526-byte gzip JSON archive, SHA-256 verified after read-back. No public market data artifact. It is not Parquet and is not an independently audited cross-sectional PIT dataset.
- First durable family: 40 completed jobs, zero failures; rerun: zero new jobs, exact archive reuse.
- Second deterministic adaptive generation: 8 new jobs selected from development-window evidence, 48 cumulative completed, zero failures or pending. Family multiplicity counts all 48 trials. Zero qualifying second-generation candidates; first generation also qualified zero. No strategy promoted.
- Walk-forward: 23 folds and 1,449 sessions. Aggregate exploratory results: strategy portfolio +29.28%, stress +13.14%, SPY +111.56%; no alpha claim.
- Qlib 0.9.7 on GitHub-hosted Python 3.10 synthetic fixture: 379 training, 249 test and 249 valid IC sessions. Real-data Qlib still requires a secure runner and audited multi-asset inputs.
- CI passed on efceb77c13a79af4aca655c317b9a79598f9026c. No scheduled task, production release, orders or billable AI calls.

## Remaining gates
- The research archive is a direct-source exploratory dataset; 12 legacy inventory datasets are still unverified. The plan must not present an exploratory result as independent evidence.
- Sol/Astra accepts verified direct exploratory families as proposal evidence but remains disabled by default and blocked by the operational quota/shared-cost admission. No paid calls were attempted. Existing shared budget concurrency still needs integration review.
- Secure Qlib real-data cloud execution, historical sector/constituent and fundamental coverage, durable Parquet conversion, and aligned paper execution with John/Buffy/Cliff/Ed are outstanding. Never inject private data into the public repository or CI logs.
- No qualifying candidate for prospective promotion; human review remains mandatory. The preview storage credential is dedicated to the research branch and expires Jan 15, 2027; rotate securely before expiry if continued use is required. It is not configured in production.
- Preview-only fixed diagnostic is idempotent and returns aggregate data; keep deployment protection enabled. No new compute subscription was provisioned. Actual Vercel usage charges were not verified.
