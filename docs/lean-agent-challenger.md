# Lean agent challenger — isolated protocol

Production continues using its existing prompts, effort, models, risk rules and schedules. This branch adds an opt-in runner primitive only; do not enable it for live agents or automatically submit paid requests.

## Measurement
Control and challenger must use the same frozen point-in-time input and tool responses, model version, portfolio, execution horizon, constraints and fee assumptions. Record full raw evidence, exact request hashes, output validity, citations, tool failures, cost including failed calls, latency and normalized allocations. Neither replay may submit orders. The cost ceiling must be authorized before a paid trial. Do not infer alpha from decision agreement.

1. Compare the current max-effort policy with exact duplicate evidence references (this branch). Do not compress unique evidence.
2. If valid and reproducible, test shorter structured justifications while preserving the required schema and citations.
3. Only after the above test xhigh/high effort versus max on paired inputs. Measure complete output, evidence coverage, risk validity, decision drift and net-of-cost prospective paper return; no promotion based on one-day agreement.
4. Retry reuse: reuse evidence only where its source identity, cutoff, freshness and input hash match; refresh time-sensitive news and portfolio state. Never reuse another agent's private history or prior response IDs; never duplicate an uncertain paid submission.
5. Shared market cache must be versioned by immutable data identity and cutoff, never by ticker alone; leave portfolio and decision history agent-specific. Longer background completion tiers are a separate trial, only if compatible with trading deadlines.
6. Pre-register the production promotion decision based on a sufficient prospective paired sample and risk controls. Report insufficient evidence, not a winner, if precision is inadequate.

Targets $0.60 Buffy and $0.80 Cliff per successful run are hypotheses, not enforced production limits. This PR does not enable or schedule the challenger and does not spend API credits.

## Lossless columnar evidence trial
A separate opt-in flag packs homogeneous annual/quarterly SEC series and weekly prices into explicit column names and ordered rows. All source fields and raw audit outputs are preserved; malformed or heterogeneous rows remain unchanged. The evidence cap is measured on the packed representation. Compare duplicate-only and columnar-only variants independently, then a combined variant. Offline analysis of the Dec 14 log shows exact repeated research data were omitted by the original cap; duplicate references alone would not save those bytes. No live activation, paid replay or quality claim until paired evaluation.

## Incremental planning and output discipline
The incremental variant only changes Sol's planner packet for daily non-rebalance runs, with an explicitly supplied valid baseline from the same participant, experiment, settings, prompt and model, same universe/source identity and newer cutoff within four days. It preserves every changed candidate row, candidate ordering, current market, technical evidence, portfolio, holdings and history. Previous queries are hints only; all tools refresh. No packet is used if larger than the full input. Astra still sees the original full current snapshot and all tools. Retry reuse and this variant are separate, never combined. A concise-output variant adds a prompt instruction without changing schema, effort, or coverage requirements. Both are opt-in, not wired to production callers. Neither claims savings or alpha until paid paired evaluation. On 14 Dec both successful runs were weekly rebalances and therefore ineligible. 

## Paired frozen-evidence operator trial
Read-only dry planning (no API): `node --env-file-if-exists=.env.local --conditions=react-server --import tsx scripts/lean-frozen-replay.ts --run-id UUID --variant compact`. Explicit paid execution adds `--execute --max-usd 1 --out NEW_LOCAL_FILE`; both arms must fit the same conservative output cap before either is submitted. No retries, no order routing, no live tools, no DB writes. Use compact, concise and effort independently. This is a fixed-evidence test, not a faithful replay of the original tool-selection loop; historical tool logs may include data omitted from the original prompt. It tests schema validity, decision drift, actual usage and latency, not alpha. Max-effort outputs may truncate under $1; record that failure rather than weakening the control silently. Only use reviewed archived snapshots and current verified prices; provider knowledge can still cause historical hindsight. Prospective paired paper returns and independent risk validation remain necessary.

## Shared public evidence registry
The exact-content registry admits only matching dated public SEC fundamentals and price histories across distinct participants, with the same session, source identity, price/filing cutoffs, request and response. It excludes private portfolio/history, news, failed and future payloads; it is not a live cache and does not make a previous fetch fresh. It can be used by the paired trial to measure reusable source data. Actual saved model tokens require further architecture and measurement; Buffy and Cliff used different Astra releases on Dec 14, so cross-model cache savings are not assumed. No new Neon rows or paid calls.

## Preview count-only preflight
The existing SSO-protected preview-health probe optionally counts the exact frozen compact/control packets for four fixed archived runs. It returns only aggregate counts, common output ceiling and conservative reserve. It cannot submit generation, modify data or trade. The CLI and probe share request preparation; the probe is not available in production.

## Replay serialization v2
Both control and challenger now embed parsed archived JSON exactly once. Non-JSON tool outputs remain tagged raw strings. This removes artificial nested JSON escaping in the research harness, not a change to the production prompt or a claimed production saving. Recount exact token admission for both arms. The $1 combined cap and identical output limits are unchanged. Do not interpret reduced token counts of the test harness as new realized production savings.
