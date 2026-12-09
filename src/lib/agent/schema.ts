import { z } from "zod";

/**
 * Salida estructurada del agente. Se envía como JSON Schema estricto (text.format) y se vuelve a
 * validar con zod en el servidor. Contiene sólo justificaciones resumidas y verificables:
 * no se solicita ni se almacena razonamiento privado del modelo.
 */

const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });
const str = { type: "string" };
const num = { type: "number" };
const strArr = { type: "array", items: str };
const uncertainty = { type: "string", enum: ["low", "medium", "high", "very_high"] };
const horizon = { type: "string", enum: ["3-6m", "6-12m", "1-3y", "3y+"] };

function obj(properties: Record<string, object>) {
  return { type: "object", additionalProperties: false, required: Object.keys(properties), properties };
}

export const ANALYSIS_JSON_SCHEMA = obj({
  risk_policy: nullable(obj({max_position_weight:num,max_sector_weight:num,max_positions:{type:"integer"},rationale:str})),
  market_summary: str,
  macro_assessment: str,
  portfolio_assessment: str,
  investment_hypotheses: {
    type: "array",
    items: obj({
      id: str,
      hypothesis: str,
      status: { type: "string", enum: ["new", "maintained", "revised", "abandoned"] },
      evidence: str,
    }),
  },
  assets_evaluated: {
    type: "array",
    items: obj({
      symbol: str,
      summary: str,
      business_quality: str,
      competitive_advantages: str,
      growth_potential: str,
      expectations_implied_by_price: str,
      intrinsic_value_low: nullable(num),
      intrinsic_value_high: nullable(num),
      valuation_method: nullable(str),
      margin_of_safety: nullable(num),
      uncertainty,
      key_risks: strArr,
    }),
  },
  decisions: {
    type: "array",
    items: obj({
      symbol: str,
      action: { type: "string", enum: ["buy", "sell", "hold"] },
      target_weight: num,
      thesis: str,
      opportunity_cost: str,
      uncertainty,
      conviction: num,
      risks: strArr,
      horizon,
      invalidation_conditions: strArr,
      intrinsic_value_low: nullable(num),
      intrinsic_value_high: nullable(num),
      valuation_method: nullable(str),
      extraordinary: { type: "boolean" },
      extraordinary_reason: nullable(str),
      sources: strArr,
    }),
  },
  thesis_reviews: {
    type: "array",
    items: obj({
      symbol: str,
      decision_reference: nullable(str),
      verdict: { type: "string", enum: ["confirmed", "partially_confirmed", "refuted", "too_early", "inconclusive"] },
      explanation: str,
      factors: strArr,
      lesson: nullable(str),
    }),
  },
  top_opportunities: strArr,
  top_risks: strArr,
  diversification_assessment: str,
  cash_target_weight: num,
  no_trade_rationale: nullable(str),
  sources: {
    type: "array",
    items: obj({
      id: str,
      type: { type: "string", enum: ["price_data", "sec_filing", "news", "macro", "portfolio", "decision_history", "screen", "other"] },
      description: str,
      as_of: nullable(str),
    }),
  },
});

const unc = z.enum(["low", "medium", "high", "very_high"]);

export const analysisSchema = z
  .object({
    risk_policy: z.object({max_position_weight:z.number().min(.01).max(1),max_sector_weight:z.number().min(.05).max(1),max_positions:z.number().int().min(1).max(503),rationale:z.string().trim().min(1)}).nullable().optional(),
    market_summary: z.string().min(1),
    macro_assessment: z.string(),
    portfolio_assessment: z.string(),
    investment_hypotheses: z.array(
      z.object({ id: z.string(), hypothesis: z.string(), status: z.enum(["new", "maintained", "revised", "abandoned"]), evidence: z.string() }),
    ),
    assets_evaluated: z.array(
      z.object({
        symbol: z.string().min(1),
        summary: z.string(),
        business_quality: z.string(),
        competitive_advantages: z.string(),
        growth_potential: z.string(),
        expectations_implied_by_price: z.string(),
        intrinsic_value_low: z.number().nullable(),
        intrinsic_value_high: z.number().nullable(),
        valuation_method: z.string().nullable(),
        margin_of_safety: z.number().nullable(),
        uncertainty: unc,
        key_risks: z.array(z.string()),
      }),
    ),
    decisions: z.array(
      z.object({
        symbol: z.string().min(1).max(12),
        action: z.enum(["buy", "sell", "hold"]),
        target_weight: z.number().min(0).max(1),
        thesis: z.string().min(1),
        opportunity_cost: z.string(),
        uncertainty: unc,
        conviction: z.number().min(0).max(1),
        risks: z.array(z.string()),
        horizon: z.enum(["3-6m", "6-12m", "1-3y", "3y+"]),
        invalidation_conditions: z.array(z.string()),
        intrinsic_value_low: z.number().nullable(),
        intrinsic_value_high: z.number().nullable(),
        valuation_method: z.string().nullable(),
        extraordinary: z.boolean(),
        extraordinary_reason: z.string().nullable(),
        sources: z.array(z.string()),
      }),
    ),
    thesis_reviews: z.array(
      z.object({
        symbol: z.string(),
        decision_reference: z.string().nullable(),
        verdict: z.enum(["confirmed", "partially_confirmed", "refuted", "too_early", "inconclusive"]),
        explanation: z.string(),
        factors: z.array(z.string()),
        lesson: z.string().nullable(),
      }),
    ),
    top_opportunities: z.array(z.string()),
    top_risks: z.array(z.string()),
    diversification_assessment: z.string(),
    cash_target_weight: z.number().min(0).max(1),
    no_trade_rationale: z.string().nullable(),
    sources: z.array(
      z.object({
        id: z.string(),
        type: z.enum(["price_data", "sec_filing", "news", "macro", "portfolio", "decision_history", "screen", "other"]),
        description: z.string(),
        as_of: z.string().nullable(),
      }),
    ),
  })
  .superRefine((a, ctx) => {
    const seen = new Set<string>();
    for (const d of a.decisions) {
      const s = d.symbol.toUpperCase();
      if (seen.has(s)) ctx.addIssue({ code: "custom", message: `Decisión duplicada para ${s}` });
      seen.add(s);
      if (d.extraordinary && !d.extraordinary_reason)
        ctx.addIssue({ code: "custom", message: `${s}: decisión extraordinaria sin justificación` });
      if (d.action === "sell" && d.target_weight > 0.999)
        ctx.addIssue({ code: "custom", message: `${s}: venta con peso objetivo 100%` });
    }
    const total = a.decisions.reduce((s, d) => s + d.target_weight, 0);
    if (total > 1.0001) ctx.addIssue({ code: "custom", message: `La suma de pesos objetivo (${total.toFixed(4)}) supera 100%` });
  });

export type Analysis = z.infer<typeof analysisSchema>;
