# Benji quantitative research architecture

## References (not claims of replication)
- [Microsoft Qlib](https://github.com/microsoft/qlib) and [RD-Agent(Q)](https://github.com/microsoft/RD-Agent/blob/main/docs/scens/quant_agent_fin.rst): feature/model research, frozen executable experiments.
- [AQR Value and Momentum Everywhere](https://www.aqr.com/Insights/Datasets/Value-and-Momentum-Everywhere-Factors-Monthly), [Buffett's Alpha](https://www.aqr.com/Insights/Research/Journal-Article/Buffetts-Alpha), [Quality Minus Junk](https://www.aqr.com/Insights/Research/Working-paper/Quality-minus-Junk): published factor families, not equivalent to long-only Benji implementations.
- [Open Source Asset Pricing](https://github.com/OpenSourceAP/CrossSection): candidate factor definitions and replication code.
- [Quant-Arena](https://arxiv.org/abs/2610.30113): exposure, ranking-to-portfolio gap, sealed evaluation.
- [QuantConnect LEAN](https://github.com/QuantConnect/Lean), [FINSABER](https://github.com/waylonli/FINSABER): shared simulation/execution and independent evaluation references.

## Implemented first increment
A native TypeScript fixed reference factor diagnostic uses historical membership and adjusted open/close prices. It ranks before observing the outcome, evaluates same-size random selections with deterministic seeds, aggregates by date, and reports net illustrative trading cost, RankIC, and Holm-adjusted robust tests. It is exploratory, not a portfolio backtest or proof of alpha. All four references are fixed prior to this run. No AI calls.

The local operator export script produces minimal Qlib CSV inputs (open/close/volume) and a membership manifest. This is NOT a working Qlib provider or Alpha158 reproduction. The stored price archive lacks full OHLC and adjustment factor fields; acquire and audit those fields before enabling Alpha158. Use separate date-aware membership filtering. Never substitute today's S&P500 members.

## Next integration gates
1. Pin reviewed external Qlib and RD-Agent versions, license/dependency audit; run isolated Python research worker, with no broker/order credentials, bounded CPU/memory/time and no outbound network for generated code.
2. Build point-in-time full OHLC and membership adapters; validate against native baseline, then run published Qlib benchmarks. Keep data and experiment output versioned.
3. Register published AQR and Open Source Asset Pricing definitions with explicit long-only differences; evaluate factor attribution and cost/exposure-matched controls. No automatic parameter search until multiple-testing and held-out protocol are registered.
4. Use Sol/Astra for constrained hypothesis generation; deterministic allowlisted operators only. Research budget remains USD 1 per set and USD 10 monthly shared. Do not install or run unrestricted external agents in production.
5. Freeze strategy code and use one signal/execution implementation for shadow and historical environments; validate fills, delistings, fees, corporate actions and cash. Current direct-LLM agents remain controls.
6. Validate prospectively, calculate power for target economic effect, require human review; do not promote low-fidelity winners or interpret repeated historical fits as independent evidence.

The initial diagnostic does not implement external ML, full AQR factor replication, independent LLM challengers, or a unified live execution engine.