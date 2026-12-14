import { z } from "zod";

/**
 * Configuración experimental versionada. El modelo de IA NO puede modificarla:
 * sólo se cambia desde Settings (usuario autenticado) y cada cambio queda registrado.
 */
export const reasoningEffort = z.enum(["low", "medium", "high", "xhigh", "max"]);

export const researchConfigSchema = z.object({
 enabled:z.boolean().default(false),
 model:z.enum(["gpt-6.2-sol","gpt-6.3-astra","gpt-6.2-astra"]).default("gpt-6.2-sol"),
 reasoning_effort:reasoningEffort.default("medium"),
 max_output_tokens:z.number().int().min(1000).max(12000).default(5000),
 max_tool_calls:z.number().int().min(1).max(30).default(12),
 max_evidence_chars:z.number().int().min(4000).max(80000).default(60000),
 budget_fraction:z.number().min(.05).max(.5).default(.3),
});
export const riskConfigSchema = z.object({
  position_limit_mode: z.enum(["fixed","model"]).optional(),
  sector_limit_mode: z.enum(["fixed","model"]).optional(),
  count_limit_mode: z.enum(["fixed","model"]).optional(),
  max_position_weight: z.number().min(0.01).max(1).default(0.2),
  max_sector_weight: z.number().min(0.05).max(1).default(0.4),
  max_positions: z.number().int().min(1).max(600).default(15),
  /** Rotación máxima (compras+ventas)/2 sobre el valor de cartera en un rebalanceo ordinario. */
  max_turnover_rebalance: z.number().min(0).max(2).default(0.5),
  /** Rotación máxima en un día hábil no programado (decisiones extraordinarias). */
  max_turnover_extraordinary: z.number().min(0).max(2).default(0.15),
  /** Rotación acumulada máxima en los últimos 30 días corridos. */
  max_turnover_30d: z.number().min(0).max(5).default(1.0),
  min_order_notional: z.number().min(1).default(5),
  /** Margen de tolerancia sobre límites de peso por movimiento de precios entre análisis y ejecución. */
  weight_tolerance: z.number().min(0).max(0.05).default(0.005),
  /** Las compras sólo pueden usar este % del efectivo disponible (colchón para slippage). */
  cash_buffer: z.number().min(0).max(0.1).default(0.01),
});

/** Draft strategies are versioned but never scheduled or sent to the broker.
 * Activation requires a dedicated execution ledger and verified model pricing. */
export const agentProfileSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(60),
  model: z.string().trim().min(1).max(120),
  mandate: z.string().trim().min(10).max(6000),
  methodology:z.enum(["fundamental","hybrid"]).optional(),
  execution_backend:z.enum(["alpaca_paper","internal_paper"]).optional(),
  risk_profile: z.enum(["conservative","moderate","aggressive"]).optional(),
  research:researchConfigSchema.optional(),
  reasoning_effort_daily:reasoningEffort.optional(),
  reasoning_effort_weekly:reasoningEffort.optional(),
  risk: riskConfigSchema,
  analysis_frequency: z.enum(["daily","weekly_only"]),
  rebalance_frequency: z.enum(["weekly","biweekly","monthly"]),
  max_run_cost_usd: z.number().min(.01).max(5).default(1),
  monthly_limit_usd: z.number().min(.01).max(30).default(10),
  account_slot: z.number().int().min(2).max(4).optional(),
  account_fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  status: z.enum(["draft","active"]),
}).refine(p=>p.status==="draft" || p.execution_backend==="internal_paper" ? !p.account_slot&&!p.account_fingerprint : !!p.account_slot&&!!p.account_fingerprint,"Active profiles require verified account identity; drafts cannot bind a broker");
export type AgentProfile = z.infer<typeof agentProfileSchema>;

export const experimentConfigSchema = z.object({
  research: researchConfigSchema.default(researchConfigSchema.parse({})),
  agent_profiles: z.array(agentProfileSchema).max(12).default([]),
  primary_account_fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  agent_enabled: z.boolean().default(true),
  kill_switch: z.boolean().default(false),
  execution_mode: z.enum(["dry_run", "paper"]).default("dry_run"),
  model: z.string().min(1).default("gpt-6.3-astra"),
  reasoning_effort_daily: reasoningEffort.default("medium"),
  reasoning_effort_weekly: reasoningEffort.default("high"),
  analysis_frequency: z.enum(["daily", "weekly_only"]).default("daily"),
  rebalance_frequency: z.enum(["weekly", "biweekly", "monthly"]).default("weekly"),
  risk: riskConfigSchema.default(riskConfigSchema.parse({})),
  budget: z
    .object({
      monthly_limit_usd: z.number().min(0).default(30),
      monthly_target_usd: z.number().min(0).default(20),
      max_run_cost_usd: z.number().min(0.01).default(2.5),
    })
    .default({ monthly_limit_usd: 30, monthly_target_usd: 20, max_run_cost_usd: 2.5 }),
  agent: z
    .object({
      max_tool_calls_daily: z.number().int().min(0).max(60).default(10),
      max_tool_calls_weekly: z.number().int().min(0).max(80).default(30),
      max_output_tokens: z.number().int().min(1000).max(128000).default(12000),
      max_input_tokens: z.number().int().min(10000).max(120000).default(120000),
      candidates_daily: z.number().int().min(0).max(100).default(12),
      candidates_weekly: z.number().int().min(0).max(150).default(35),
    })
    .default({
      max_tool_calls_daily: 10,
      max_tool_calls_weekly: 30,
      max_output_tokens: 12000,
      max_input_tokens:120000,
      candidates_daily: 12,
      candidates_weekly: 35,
    }),
  simulated_commission_bps: z.number().min(0).max(100).default(0),
}).superRefine((c,ctx)=>{
 const active=c.agent_profiles.filter(a=>a.status==="active");
 for(const key of ["id","name","account_slot","account_fingerprint"] as const){
 const values=active.map(a=>a[key]).filter(v=>v!=null);if(new Set(values).size!==values.length)ctx.addIssue({code:"custom",message:"Duplicate active agent "+key,path:["agent_profiles"]});
 }
 if(active.some(a=>a.account_fingerprint&&a.account_fingerprint===c.primary_account_fingerprint))ctx.addIssue({code:"custom",message:"Primary account reused",path:["agent_profiles"]});
});

export type RiskConfig = z.infer<typeof riskConfigSchema>;
export type ExperimentConfig = z.infer<typeof experimentConfigSchema>;

export const defaultConfig = (): ExperimentConfig => experimentConfigSchema.parse({});
