# Benji cloud-only research

No Mac RAM, disk, or local execution. Use the existing Vercel SSO-protected Preview for a bounded, read-only SPY experiment, and GitHub Actions for automated code tests. No new cron, no real-money trading, no production database access.

The fixed SPY preview endpoint fetches adjusted daily SIP prices directly from Alpaca and compares them against the separate Alpaca exchange-calendar endpoint. It executes 40 exploratory variants and walk-forward diagnostics, returns aggregate metrics and checksums only. The raw feed is not published or committed. This is a smoke test, not a research archive approval or independent performance confirmation. The endpoint must remain protected by Vercel Preview access control and must not be exposed in production.

Next stages: protected durable source ingestion into a separate research-only archive, verified calendar/adjustment manifests, persistent cloud worker for Qlib and wider datasets with licensed data access. GitHub-hosted Linux runners are suitable for bounded compute, but credentials must be injected using a reviewed protected environment; never copy secrets to source, public logs or artifacts. For persistent storage, use the existing private archive or Neon Research only for compact records after quota admission. No paid runner, GPU or new storage plan authorized. Actual included cloud usage and licensing remain subject to account limits.

Model research remains blocked until the shared budget path and exact dataset admission are verified. No change to the existing operational agents or schedule.
