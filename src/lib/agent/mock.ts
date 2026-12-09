import type { Analysis } from "./schema";
import type { ScreenRow } from "@/lib/intelligence/screen";

/**
 * MOCK — agente por reglas para probar el circuito SIN OpenAI (ALLOW_MOCKS=true).
 * No es inteligencia artificial ni una recomendación: compra con igual peso los primeros
 * candidatos del screening en días de rebalanceo y mantiene el resto. Todo queda marcado is_mock.
 */
export function mockAnalysis(p: {
  candidates: ScreenRow[];
  holdings: { symbol: string; weight: number }[];
  isScheduledRebalance: boolean;
  cutoffDate: string;
}): Analysis {
  const buys = p.isScheduledRebalance
    ? p.candidates.slice(0, 8).filter((c) => !p.holdings.some((h) => h.symbol === c.symbol))
    : [];
  const decisions: Analysis["decisions"] = [
    ...p.holdings.map((h) => ({
      symbol: h.symbol, action: "hold" as const, target_weight: Math.round(h.weight * 1e4) / 1e4,
      thesis: "MOCK: se mantiene (regla fija).", opportunity_cost: "MOCK", uncertainty: "high" as const, conviction: 0,
      risks: ["MOCK"], horizon: "6-12m" as const, invalidation_conditions: ["MOCK"], intrinsic_value_low: null,
      intrinsic_value_high: null, valuation_method: null, extraordinary: false, extraordinary_reason: null, sources: ["mock"],
    })),
    ...buys.map((c) => ({
      symbol: c.symbol, action: "buy" as const, target_weight: 0.1,
      thesis: `MOCK: candidato #${c.symbol} del screening determinístico (score ${c.composite.toFixed(3)}). No es análisis de IA.`,
      opportunity_cost: "MOCK", uncertainty: "very_high" as const, conviction: 0, risks: ["MOCK: sin análisis"],
      horizon: "6-12m" as const, invalidation_conditions: ["MOCK"], intrinsic_value_low: null, intrinsic_value_high: null,
      valuation_method: null, extraordinary: false, extraordinary_reason: null, sources: [`screen:${p.cutoffDate}`],
    })),
  ];
  return {
    market_summary: "MOCK — análisis simulado por reglas, sin modelo de IA. No usar como resultado.",
    macro_assessment: "MOCK", portfolio_assessment: "MOCK", investment_hypotheses: [], assets_evaluated: [],
    decisions, thesis_reviews: [], top_opportunities: ["MOCK"], top_risks: ["MOCK"],
    diversification_assessment: "MOCK", cash_target_weight: Math.max(0, 1 - decisions.reduce((s, d) => s + d.target_weight, 0)),
    no_trade_rationale: buys.length ? null : "MOCK: no es día de rebalanceo",
    sources: [{ id: `screen:${p.cutoffDate}`, type: "screen", description: "Screening determinístico (MOCK)", as_of: p.cutoffDate }],
  };
}
