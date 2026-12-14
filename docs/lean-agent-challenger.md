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
