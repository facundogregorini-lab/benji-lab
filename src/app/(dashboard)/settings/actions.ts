"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment, saveConfig } from "@/lib/data/repo";
import { checkModel } from "@/lib/experiment/agent-accounts";
import { activateAgent } from "@/lib/experiment/activate-agent";
import { agentProfileSchema, experimentConfigSchema } from "@/lib/experiment/config";
import { addParticipant, ensureExperiment, startExperiment } from "@/lib/experiment/lifecycle";
import { verifyModel } from "@/lib/agent/runner";
import { placeManualOrder } from "@/lib/portfolio/manual";
import { runJob, todayNY, type JobName } from "@/lib/jobs/routines";
import { runAnalysis } from "@/lib/experiment/analysis";
import { cancelOpenOrders } from "@/lib/execution/engine";
import { tradingDays } from "@/lib/calendar/market";
import { addDays } from "@/lib/calendar/time";
import { nextTradingDay, previousTradingDay } from "@/lib/calendar/schedule";

export interface ActionState {
  ok: boolean;
  message: string;
}

/** Límite simple por acción (persistido en DB: funciona entre instancias serverless). */
async function throttle(key: string, seconds: number) {
  const r = await sql()<{ key: string }[]>`
    insert into data_cache (key, value, source, expires_at) values (${`ratelimit:${key}`}, ${sql().json({})}, 'ratelimit', now() + make_interval(secs => ${seconds}))
    on conflict (key) do update set value = excluded.value, fetched_at = now(), expires_at = excluded.expires_at
      where data_cache.expires_at < now()
    returning key`;
  if (!r[0]) throw new Error(`Esperá unos segundos antes de repetir esta acción`);
}

async function guard<T>(fn: (actor: string) => Promise<T>, okMessage: (r: T) => string): Promise<ActionState> {
  const viewer = await requireAdmin();
  try {
    const r = await fn(viewer.email);
    revalidatePath("/", "layout");
    return { ok: true, message: okMessage(r) };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

const num = (fd: FormData, k: string) => Number(String(fd.get(k) ?? "").replace(",", "."));
const pct = (fd: FormData, k: string) => num(fd, k) / 100;

export async function createExperimentAction(_?: ActionState, __?: FormData): Promise<ActionState> {
  return guard((actor) => ensureExperiment(actor), () => "Experimento creado en borrador (dry-run)");
}

export async function startExperimentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async (actor) => {
    if (String(fd.get("confirm")) !== "INICIAR") throw new Error("Escribí INICIAR para confirmar");
    return startExperiment(String(fd.get("start_date")), actor);
  }, () => "Experimento iniciado: USD 10.000 por participante, modo paper");
}

export async function saveSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async (actor) => {
    const exp = await getCurrentExperiment();
    if (!exp) throw new Error("No existe experimento");
    const { config,version } = await getConfig(exp.id);
    const next = experimentConfigSchema.parse({
      ...config,
      agent_enabled: fd.get("agent_enabled") === "on",
      kill_switch: fd.get("kill_switch") === "on",
      // Antes del inicio sólo dry-run; nunca existe un modo "live".
      execution_mode: exp.status === "active" && fd.get("execution_mode") === "paper" ? "paper" : "dry_run",
      model: String(fd.get("model") ?? config.model).trim(),
      reasoning_effort_daily: String(fd.get("reasoning_effort_daily")),
      reasoning_effort_weekly: String(fd.get("reasoning_effort_weekly")),
      research: fd.has("research_model") ? {enabled:fd.get("research_enabled")==="on",model:String(fd.get("research_model")),reasoning_effort:String(fd.get("research_effort")),max_output_tokens:num(fd,"research_output_tokens"),max_tool_calls:num(fd,"research_tool_calls"),max_evidence_chars:num(fd,"research_evidence_chars"),budget_fraction:pct(fd,"research_budget_pct")} : config.research,
      agent:{...config.agent,max_input_tokens:fd.has("max_input_tokens")?num(fd,"max_input_tokens"):config.agent.max_input_tokens,max_output_tokens:fd.has("max_output_tokens")?num(fd,"max_output_tokens"):config.agent.max_output_tokens,max_tool_calls_daily:fd.has("max_tool_calls_daily")?num(fd,"max_tool_calls_daily"):config.agent.max_tool_calls_daily,max_tool_calls_weekly:fd.has("max_tool_calls_weekly")?num(fd,"max_tool_calls_weekly"):config.agent.max_tool_calls_weekly},
      analysis_frequency: String(fd.get("analysis_frequency")),
      rebalance_frequency: String(fd.get("rebalance_frequency")),
      risk: {
        ...config.risk,
        position_limit_mode:String(fd.get("position_limit_mode")??config.risk.position_limit_mode??"fixed"),
        sector_limit_mode:String(fd.get("sector_limit_mode")??config.risk.sector_limit_mode??"fixed"),
        count_limit_mode:String(fd.get("count_limit_mode")??config.risk.count_limit_mode??"fixed"),
        max_position_weight: pct(fd, "max_position_weight"),
        max_sector_weight: pct(fd, "max_sector_weight"),
        max_positions: num(fd, "max_positions"),
        max_turnover_rebalance: pct(fd, "max_turnover_rebalance"),
        max_turnover_extraordinary: pct(fd, "max_turnover_extraordinary"),
      },
      budget: { ...config.budget, monthly_limit_usd: num(fd, "monthly_limit_usd"), max_run_cost_usd: num(fd, "max_run_cost_usd") },
    });
    if (next.model !== config.model && flags.hasOpenAI()) {
      checkModel(next.model);
      const v = await verifyModel(next.model);
      if (!v.ok) throw new Error(`El modelo "${next.model}" no está disponible en la API: ${v.error}`);
    }
    if(next.research.enabled && (!config.research.enabled||next.research.model!==config.research.model)) {const v=await verifyModel(next.research.model);if(!v.ok)throw Error("Modelo investigador no disponible");}
    const reason = String(fd.get("reason") ?? "").trim();
    if (exp.status === "active" && !reason) throw new Error("Con el experimento activo, todo cambio requiere un motivo (queda en el registro metodológico)");
    return saveConfig(exp.id, next, actor, reason || "Ajuste previo al inicio",version);
  }, () => "Configuración guardada como nueva versión");
}

export async function toggleKillSwitchAction(_?: ActionState, __?: FormData): Promise<ActionState> {
  return guard(async (actor) => {
    const exp = await getCurrentExperiment();
    if (!exp) throw new Error("No existe experimento");
    const { config,version } = await getConfig(exp.id);
    await saveConfig(exp.id, { ...config, kill_switch: !config.kill_switch }, actor, config.kill_switch ? "Kill switch desactivado" : "Kill switch ACTIVADO",version);
    return !config.kill_switch;
  }, (on) => (on ? "Kill switch activado: no se envían órdenes" : "Kill switch desactivado"));
}

export async function saveAgentProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async (actor) => {
    await throttle("agent-profile:"+actor, 2);
    const exp=await getCurrentExperiment();
    if(!exp) throw Error("No existe experimento");
    const {config,version}=await getConfig(exp.id);
    const id=String(fd.get("profile_id")??"");
    const existing=config.agent_profiles.find(p=>p.id===id);
    if(id&&!existing) throw Error("Estrategia no encontrada");
    if(existing?.status==="active") throw Error("El mandato activo es inmutable; creá una nueva estrategia para conservar la comparabilidad");
    if(!existing&&config.agent_profiles.length>=12) throw Error("Máximo de 12 estrategias en borrador");
    const profile=agentProfileSchema.parse({
      ...existing,
      id:existing?.id??randomUUID(),
      name:String(fd.get("name")??""),
      model:existing?.model??config.model,
      mandate:String(fd.get("mandate")??"").trim()||"Aplicar la metodología general de Benji.",
      risk_profile:String(fd.get("risk_profile")??existing?.risk_profile??"moderate"),
      methodology:String(fd.get("methodology")??existing?.methodology??"fundamental"),
      execution_backend:(fd.get("methodology")??existing?.methodology)==="hybrid"?"internal_paper":"alpaca_paper",
      risk:{...config.risk,position_limit_mode:String(fd.get("position_limit_mode")??"fixed"),sector_limit_mode:String(fd.get("sector_limit_mode")??"fixed"),count_limit_mode:String(fd.get("count_limit_mode")??"fixed"),max_position_weight:pct(fd,"max_position_weight"),max_sector_weight:pct(fd,"max_sector_weight"),max_positions:num(fd,"max_positions")},
      analysis_frequency:String(fd.get("analysis_frequency")),
      rebalance_frequency:String(fd.get("rebalance_frequency")),
      max_run_cost_usd:existing?.max_run_cost_usd??Math.min(1,config.budget.max_run_cost_usd),
      monthly_limit_usd:existing?.monthly_limit_usd??Math.min(10,config.budget.monthly_limit_usd||.01),
      status:"draft",
    });
    if(config.agent_profiles.some(p=>p.id!==profile.id&&p.name.toLowerCase()===profile.name.toLowerCase()))throw Error("Ya existe una estrategia con ese nombre");
    const profiles=existing?config.agent_profiles.map(p=>p.id===profile.id?profile:p):[...config.agent_profiles,profile];
    return saveConfig(exp.id,{...config,agent_profiles:profiles},actor,"Estrategia en borrador: "+profile.name,version);
  },()=> "Estrategia guardada en borrador. No se programan análisis ni órdenes.");
}

export async function activateAgentAction(_:ActionState,fd:FormData):Promise<ActionState>{
 return guard(async actor=>{
  await throttle("agent-activation:"+actor,5);
  return activateAgent(String(fd.get("profile_id")),num(fd,"account_slot"),actor);
 },start=>"Agente activado desde "+start+". Sólo cuenta paper.");
}

export async function addParticipantAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async (actor) => {
    const exp=await getCurrentExperiment();
    if(exp?.status==="active") throw Error("La activación de nuevas carteras requiere aislamiento de ejecución. Configurá una estrategia en borrador.");
    const kind = fd.get("kind") === "human" ? "human" : "ai_agent";
    const model = String(fd.get("model") ?? "").trim() || undefined;
    if (kind === "ai_agent") {
      if (!model) throw new Error("Indicá el identificador exacto del modelo (p. ej. gpt-6.2-sol)");
      if (flags.hasOpenAI()) {
        const v = await verifyModel(model);
        if (!v.ok) throw new Error(`OpenAI no reconoce "${model}": ${v.error}`);
      } else if (!flags.mocksAllowed()) throw new Error("Falta OPENAI_API_KEY para verificar el modelo");
    }
    await addParticipant({ kind, model, displayName: String(fd.get("display_name") ?? "") }, actor);
  }, () => "Participante agregado");
}

export async function manualOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async (actor) => {
    await throttle(`order:${actor}`, 3);
    return placeManualOrder(
      { participantId: String(fd.get("participant_id")), symbol: String(fd.get("symbol")), targetWeight: pct(fd, "target_weight"), note: String(fd.get("note") ?? "") },
      actor,
    );
  }, (r) =>
    r.approved
      ? `Aprobada por el motor de riesgo${r.paper ? ": se ejecuta en Alpaca paper en la próxima ventana" : " (dry-run: no se envía)"}`
      : `Rechazada: ${r.reasons.map((x) => x.code).join(", ")}`,
  );
}

export async function runJobAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const job = String(fd.get("job")) as JobName;
  return guard(async (actor) => {
    if (!["prepare", "analyze", "execute", "close", "monthly"].includes(job)) throw new Error("Rutina desconocida");
    await throttle(`job:${job}`, 60);
    return runJob(job, { today: todayNY(), force: true, trigger: "manual", deadline: Date.now() + 280_000 }).then((r) => ({ r, actor }));
  }, ({ r }) => `Rutina ${job}: ${JSON.stringify(r).slice(0, 300)}`);
}

/** Análisis de prueba: siempre dry-run (no crea órdenes enviables). */
export async function dryRunAnalysisAction(_?: ActionState, __?: FormData): Promise<ActionState> {
  return guard(async (actor) => {
    await throttle("dry-run", 60);
    const today = todayNY();
    const days = await tradingDays(addDays(today, -15), addDays(today, 15));
    const tradingDate = days.some((d) => d.date === today) ? today : (nextTradingDay(days, today) ?? today);
    const cutoff = previousTradingDay(days, tradingDate) ?? addDays(tradingDate, -1);
    return runAnalysis({ runType: "manual", tradingDate, cutoffDate: cutoff, isScheduledRebalance: true, forceDryRun: true, actor });
  }, (r) => `Análisis dry-run terminado: ${JSON.stringify(r).slice(0, 300)}`);
}

export async function cancelOpenOrdersAction(_?: ActionState, __?: FormData): Promise<ActionState> {
  return guard(() => cancelOpenOrders(), (n) => `Órdenes canceladas: ${JSON.stringify(n)}`);
}

export async function saveAgentCostPolicyAction(_:ActionState,fd:FormData):Promise<ActionState>{
 return guard(async actor=>{
  const exp=await getCurrentExperiment();if(!exp)throw Error("No existe experimento");
  const {config,version}=await getConfig(exp.id);
  const id=String(fd.get("profile_id")??"");
  const p=config.agent_profiles.find(x=>x.id===id&&x.status==="draft");if(!p)throw Error("Sólo se puede configurar una estrategia en borrador");
  const model=String(fd.get("model")??config.model);checkModel(model);
  const monthly=num(fd,"agent_monthly_limit_usd"),run=num(fd,"max_run_cost_usd");
  if(!Number.isFinite(monthly)||!Number.isFinite(run)||run>monthly||monthly>config.budget.monthly_limit_usd||run>config.budget.max_run_cost_usd)throw Error("Los topes individuales deben respetar el presupuesto global");
  const profile=agentProfileSchema.parse({...p,model,monthly_limit_usd:monthly,max_run_cost_usd:run});
  return saveConfig(exp.id,{...config,agent_profiles:config.agent_profiles.map(x=>x.id===id?profile:x)},actor,"Política de costos de "+p.name,version);
 },()=>"Política administrativa guardada");
}
