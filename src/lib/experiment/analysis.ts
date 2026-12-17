import { hasVerifiedDecisorPricing } from "@/lib/experiment/model-policy";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { sql, logError } from "@/lib/db";
import { env, flags } from "@/lib/env";
import { getConfig, getCurrentExperiment, getLatestUniverse, getParticipants, aiCostForMonth, logMethodologyChange, type Participant } from "@/lib/data/repo";
import { buildScreen, compactScreenRow, decisionHistory, marketContext, portfolioContext } from "@/lib/intelligence/context";
import { selectCandidates } from "@/lib/intelligence/screen";
import { PROMPT_VERSION, systemPrompt } from "@/lib/agent/prompt";
import { reconcileAbandonedResponse, retrieveSettledResponse, runInvestmentAgent, verifyModel } from "@/lib/agent/runner";
import { workflowJournal } from "@/lib/agent/workflow-journal";
import {leanWireEnabled} from "@/lib/agent/lean-production-wire";
import {RESEARCH_PLAN_JOURNAL_KEY,withinRetryWindow,type StoredResearchPlan} from "@/lib/agent/research-reuse";
import {withAgentExecution,reserveAgentRequest,linkAgentReservation,releaseRejectedAgentReservation} from "@/lib/agent/budget-reservation";
import type { ToolContext } from "@/lib/agent/tools";
import { mockAnalysis } from "@/lib/agent/mock";
import type { Analysis } from "@/lib/agent/schema";
import { costUsd, type Pricing, type Usage } from "@/lib/agent/pricing";
import { evaluateProposals, type Proposal } from "@/lib/risk/engine";
import { monthOf, nyDate, nyMinutes, parseHHMM } from "@/lib/calendar/time";
import { getBroker } from "@/lib/brokers";
import { sourcesInUse, priceSource } from "@/lib/intelligence/sources";
import { replayLedger } from "@/lib/portfolio/ledger";
import type { ExperimentConfig } from "./config";
import { resolveRisk } from "./risk-policy";
import {hybridEvidence,HYBRID_POLICY} from "./hybrid-evidence";
import { configForAgent,profileFor,eligibleAgents,isInternalAgent } from "./agent-routing";
import { withParticipantAccount } from "./agent-accounts";
import { calendarAround, tradingDayInfo } from "@/lib/calendar/market";
import { isRebalanceDay, previousTradingDay } from "@/lib/calendar/schedule";

export interface AnalysisOptions {
  runType: "daily" | "weekly" | "monthly" | "manual";
  tradingDate: string; // día de la sesión en que se ejecutarían las órdenes
  cutoffDate: string; // último cierre completo disponible (normalmente el día hábil anterior)
  isScheduledRebalance: boolean;
  forceDryRun?: boolean;
  actor?: string;
  deadline?: number;
  internalOnly?:boolean;
  retryOf?:string;
  queueOnly?:boolean;
}

export function pricingFor(model: string): Pricing {
  const e = env();
  if(model==="gpt-6.2-sol")return {model,input:2,cachedInput:.1,cacheWrite:2.5,output:10,source:"OpenAI GPT-6.2 Sol model documentation 2026-12-09; Standard short context, 30m cache"};
  if(!hasVerifiedDecisorPricing(model,e.OPENAI_MODEL))throw Error("Modelo sin tarifas verificadas");
  return {
    model,
    input: e.OPENAI_PRICE_INPUT_PER_MTOK,
    cachedInput: e.OPENAI_PRICE_CACHED_INPUT_PER_MTOK,
    cacheWrite: e.OPENAI_PRICE_CACHE_WRITE_PER_MTOK,
    output: e.OPENAI_PRICE_OUTPUT_PER_MTOK,
    source: "env OPENAI_PRICE_* (verificado en developers.openai.com/api/docs/pricing el 2026-12-14)",
  };
}

function fingerprintPortfolio(portfolio:unknown){return createHash("sha256").update(JSON.stringify(portfolio)).digest("hex");}

export const clientOrderId = (decisionId: string, side: string) =>
  `aal-${createHash("sha256").update(`${decisionId}:${side}`).digest("hex").slice(0, 32)}`;

async function ensurePromptVersionLogged(experimentId: string) {
  const last = await sql()<{ prompt_version: string }[]>`
    select prompt_version from agent_runs where experiment_id = ${experimentId} and not is_mock order by started_at desc limit 1`;
  if (last[0] && last[0].prompt_version !== PROMPT_VERSION) {
    await logMethodologyChange(experimentId, "prompt", `Prompt ${last[0].prompt_version} → ${PROMPT_VERSION}`, "system", { version: last[0].prompt_version }, { version: PROMPT_VERSION });
  }
}

async function fractionableMap(symbols: string[], useBroker: boolean): Promise<Map<string, boolean>> {
  const m = new Map<string, boolean>();
  for (const s of symbols) {
    if (!useBroker) {
      m.set(s, true);
      continue;
    }
    const key = `asset:${s}`;
    const cached = await sql()<{ value: { fractionable: boolean; tradable: boolean } }[]>`
      select value from data_cache where key = ${key} and expires_at > now()`;
    if (cached[0]) {
      m.set(s, cached[0].value.fractionable);
      continue;
    }
    try {
      const a = (await getBroker().getAsset(s)) ?? { fractionable: false, tradable: false };
      m.set(s, a.fractionable && a.tradable);
      await sql()`insert into data_cache (key, value, source, expires_at) values (${key}, ${sql().json({ fractionable: a.fractionable, tradable: a.tradable })}, ${`broker:${getBroker().id}:asset`}, now() + interval '7 days')
        on conflict (key) do update set value = excluded.value, fetched_at = now(), expires_at = excluded.expires_at`;
    } catch {
      m.set(s, false); // conservador: sin dato → sólo acciones enteras
    }
  }
  return m;
}

export async function turnoverLast30d(participantId: string, portfolioValue: number): Promise<number> {
  if (portfolioValue <= 0) return 0;
  const r = await sql()<{ t: number | null }[]>`
    select coalesce(sum(filled_qty * filled_avg_price), 0) as t from orders
    where participant_id = ${participantId} and broker <> 'dry_run' and filled_at > now() - interval '30 days'`;
  return Number(r[0]?.t ?? 0) / 2 / portfolioValue;
}

/** Modelo de cada participante IA: el principal sigue Settings; los demás tienen modelo fijo. */
export function modelFor(p: Participant, config: ExperimentConfig) {
  return p.slug === "ai-main" ? config.model : (p.model ?? config.model);
}

/** Corre el análisis para cada participante IA activo (cada uno es independiente). */
export async function runAnalysis(opts: AnalysisOptions):Promise<Record<string,unknown>> {
  opts={...opts,deadline:opts.deadline??Date.now()+240_000};
  const exp=await getCurrentExperiment();if(!exp)throw Error("No hay experimento creado");
  const {config,version}=await getConfig(exp.id);
  const all=await getParticipants(exp.id);
  const ais=eligibleAgents(all,config,opts.tradingDate).filter(p=>opts.internalOnly?isInternalAgent(p,config):!isInternalAgent(p,config));
  if(exp.status==="draft"&&opts.forceDryRun)ais.push(...all.filter(p=>p.slug==="ai-main"&&!ais.some(a=>a.id===p.id)));
  const days=opts.runType==="manual"?[]:await calendarAround(opts.tradingDate);
  if(!ais.length)throw Error("No hay participantes IA");
  const entries=await Promise.all(ais.map(async ai=>{
   try{
    const result=await withAgentExecution(ai.id,async()=>{
     if(opts.deadline&&Date.now()>opts.deadline-90_000)return {pending:true,stopReason:"invocation_deadline"};
     const [pending]=await sql()<{id:string;participant_id:string;trading_date:string;run_type:AnalysisOptions["runType"];dry_run:boolean;rebalance:boolean;settings_version:number;prompt_version:string}[]>`
      select id,participant_id,trading_date,run_type,dry_run,settings_version,prompt_version,coalesce((agent_config->>'is_scheduled_rebalance')::boolean,false) rebalance
      from agent_runs where experiment_id=${exp.id} and participant_id=${ai.id} and status='running' and agent_config->>'workflow_version'='2' order by started_at limit 1`;
     if(pending&&(pending.trading_date!==opts.tradingDate||pending.settings_version!==version||pending.prompt_version!==PROMPT_VERSION||(!pending.dry_run&&(config.kill_switch||flags.hardKillSwitch()||!config.agent_enabled)))){
      if(!await settleAbandonedWorkflow(pending,opts.deadline!))return {pending:true,stopReason:"prior_response_unreconciled"};
      return {pending:true,stopReason:"prior_workflow_settled"};
     }
     if(!opts.forceDryRun&&(config.kill_switch||flags.hardKillSwitch()||!config.agent_enabled))return {skipped:"Agentes pausados"};
     if(pending&&opts.runType==="manual"&&pending.run_type!=="manual")return {pending:true,stopReason:"scheduled_workflow_pending"};
     const c=configForAgent(ai,config);
     const rebalance=opts.runType==="manual"?opts.isScheduledRebalance:isRebalanceDay(days,opts.tradingDate,c.rebalance_frequency,ai.start_date);
     if(!pending&&opts.runType!=="manual"&&!rebalance&&c.analysis_frequency==="weekly_only")return {skipped:"Análisis sólo en rebalanceo"};
     const localOpts=pending?{...opts,runType:pending.run_type,forceDryRun:pending.dry_run,isScheduledRebalance:pending.rebalance}:{...opts,runType:opts.runType==="manual"?"manual" as const:rebalance?"weekly" as const:"daily" as const,isScheduledRebalance:rebalance};
     return isInternalAgent(ai,config)?await runAnalysisFor(ai,localOpts):flags.mocksAllowed()&&!flags.hasAlpaca()&&ai.slug==="ai-main"?await runAnalysisFor(ai,localOpts):await withParticipantAccount(ai,config,()=>runAnalysisFor(ai,localOpts));
    });
    return [ai.slug,result] as const;
   }catch(e){return [ai.slug,{error:(e as Error).message}] as const;}
  }));
  return Object.fromEntries(entries);
}

async function settleAbandonedWorkflow(run:{id:string;participant_id:string},deadline:number):Promise<boolean>{
  const [step]=await sql()<{state:string;response_id:string|null}[]>`
    select (value->>'payload')::jsonb->>'state' as state,(value->>'payload')::jsonb->>'id' as response_id
    from data_cache where source='agent-workflow-v2' and key like ${"agent-workflow:"+run.id+":%"}
      and (value->>'payload')::jsonb->>'state' in ('submitting','accepted') order by fetched_at desc limit 1`;
  if(step?.state==="submitting"||step?.state==="accepted"&&!step.response_id){
    await sql()`update agent_runs set error='uncertain_submission_requires_reconciliation' where id=${run.id} and status='running'`;
    return false;
  }
  try{
    if(step?.response_id){
      const r=await reconcileAbandonedResponse(step.response_id,deadline);
      const p=pricingFor(r.model);const u=r.usage;const c=costUsd(u,p);
      await sql()`insert into ai_usage (run_id,participant_id,model,response_id,input_tokens,cached_tokens,cache_write_tokens,output_tokens,reasoning_tokens,cost_usd,pricing)
        values (${run.id},${run.participant_id},${r.model},${r.id},${u.input_tokens},${u.cached_tokens},${u.cache_write_tokens},${u.output_tokens},${u.reasoning_tokens},${c},${sql().json(p as never)}) on conflict(response_id) do nothing`;
    }
    await sql()`update agent_runs set status='failed',error='Workflow expired or configuration changed; no orders submitted',finished_at=now(),
      agent_config=agent_config || ${sql().json({workflow_pending:false,workflow_abandoned:true} as never)}::jsonb,
      cost_usd=(select coalesce(sum(cost_usd),0) from ai_usage where run_id=${run.id}),
      response_ids=coalesce((select array_agg(response_id order by id) from ai_usage where run_id=${run.id}),ARRAY[]::text[])
      where id=${run.id} and status='running'`;
    return true;
  }catch(e){await logError("analysis.reconcile",e,{runId:run.id});return false;}
}

export async function runAnalysisFor(ai: Participant, opts: AnalysisOptions) {
  const exp = (await getCurrentExperiment())!;
  const { version: settingsVersion, config: baseConfig } = await getConfig(exp.id);
  const config = configForAgent(ai,baseConfig);
  const profile=profileFor(ai,baseConfig);

  const useMockAgent = !flags.hasOpenAI();
  if (useMockAgent && !flags.mocksAllowed()) throw new Error("Falta OPENAI_API_KEY (y ALLOW_MOCKS no está habilitado)");
  const isMock = useMockAgent || exp.is_mock || priceSource().isMock;
  const dryRun = Boolean(opts.forceDryRun || config.execution_mode === "dry_run" || exp.status !== "active" || !exp.start_date || opts.tradingDate < exp.start_date || (ai.start_date!=null && opts.tradingDate<ai.start_date) || (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "production") || isMock);

  if (!hasVerifiedDecisorPricing(config.model,env().OPENAI_MODEL)) throw new Error("Modelo sin tarifas verificadas para este experimento");
  if (!config.agent_enabled && opts.runType !== "manual") return { skipped: "Agente suspendido en Settings" };

  // Look up a terminal run before spending transfer on budget accounting.
  const existingRows=await sql()<{id:string;status:string;dry_run:boolean;settings_version:number;prompt_version:string;agent_config:Record<string,unknown>}[]>`
    select id,status,dry_run,settings_version,prompt_version,agent_config from agent_runs where participant_id=${ai.id} and trading_date=${opts.tradingDate} and run_type=${opts.runType} and agent_config->>'workflow_version'='2' and (status='running' or (${opts.runType!=="manual"} and status in ('failed','succeeded') and dry_run=${dryRun})) order by started_at desc limit 1`;
  let existing=existingRows.at(0);
  if(opts.retryOf){
    if(dryRun||existing?.id!==opts.retryOf||existing.status!=="failed")throw Error("El intento fallido ya no es el último elegible");
    existing=undefined;
  }
  if(existing?.status==="succeeded")return {skipped:"Ya existe un análisis válido para este día y tipo"};
  if(existing?.status==="failed")return {runId:existing.id,ok:false,terminal:true,stopReason:"terminal_workflow_failure_no_automatic_resubmit"};
  const spent=existing?0:await aiCostForMonth(monthOf(nyDate()));
  let remaining=existing?0:Math.min(config.budget.monthly_limit_usd-spent,profile?profile.monthly_limit_usd-await aiCostForMonth(monthOf(nyDate()),ai.id):Infinity);
  if(existing){
    if(existing.dry_run!==dryRun||existing.settings_version!==settingsVersion||existing.prompt_version!==PROMPT_VERSION)return {runId:existing.id,pending:true,stopReason:"workflow_configuration_changed_review_required"};
    remaining=Number(existing.agent_config.budget_at_start);
    if(!Number.isFinite(remaining)||remaining<=0)throw Error("Invalid persisted workflow budget");
  }
  if(opts.retryOf&&remaining<=0.01)throw Error("Presupuesto mensual agotado");
  if (!existing && !useMockAgent && remaining <= 0.01) {
    await sql()`insert into agent_runs (experiment_id, participant_id, run_type, trading_date, status, is_mock, dry_run, model_requested, prompt_version, agent_config, settings_version, skip_reason, finished_at)
      values (${exp.id}, ${ai.id}, ${opts.runType}, ${opts.tradingDate}, 'skipped', ${isMock}, ${dryRun}, ${config.model}, ${PROMPT_VERSION}, ${sql().json({})}, ${settingsVersion}, ${`Presupuesto mensual agotado (${spent.toFixed(2)} USD)`}, now())
      on conflict do nothing`;
    return { skipped: "budget" };
  }

  await ensurePromptVersionLogged(exp.id);

  const weekly = opts.runType === "weekly" || opts.runType === "manual";
  const effort = weekly ? config.reasoning_effort_weekly : config.reasoning_effort_daily;
  const agentConfig = {
    workflow_version: 2,
    lean_wire_v1:leanWireEnabled(ai.id,existing?.agent_config,!dryRun&&!isMock),
    ...(opts.retryOf?{retry_of:opts.retryOf,retry_actor:opts.actor??"admin"}:existing?.agent_config.retry_of?{retry_of:existing.agent_config.retry_of,retry_actor:existing.agent_config.retry_actor}:{}),
    research_reuse_v1: existing ? existing.agent_config.research_reuse_v1===true : !dryRun&&!isMock,
    budget_at_start: remaining,
    reasoning_effort: effort,
    research:config.research,
    max_input_tokens:config.agent.max_input_tokens,
    max_tool_calls: weekly ? config.agent.max_tool_calls_weekly : config.agent.max_tool_calls_daily,
    adaptive_output: existing ? existing.agent_config.adaptive_output===true : effort==="max",
    max_output_tokens: existing ? Number(existing.agent_config.max_output_tokens) : effort==="max" ? Math.max(64000,config.agent.max_output_tokens) : config.agent.max_output_tokens,
    candidates: weekly ? config.agent.candidates_weekly : config.agent.candidates_daily,
    max_run_cost_usd: config.budget.max_run_cost_usd,
    is_scheduled_rebalance: opts.isScheduledRebalance,
    mock_agent: useMockAgent,
    methodology:profile?.methodology??"fundamental",
    execution_backend:profile?.execution_backend??"alpaca_paper",
    mandate:profile?.mandate??null,
    risk_profile:profile?.risk_profile??null,
    strategy_id:profile?.id??"ai-main",
    account_slot:profile?.account_slot??1,
    committee_enabled: weekly && !useMockAgent && env().AI_COMMITTEE_ENABLED === "true",
  };

  // Registro idempotente del análisis (índice único por participante/tipo/día).
  const ins = existing ? [{id:existing.id}] : await sql()<{ id: string }[]>`
    insert into agent_runs (experiment_id, participant_id, run_type, trading_date, is_mock, dry_run, model_requested, prompt_version, agent_config, settings_version, data_cutoff)
    values (${exp.id}, ${ai.id}, ${opts.runType}, ${opts.tradingDate}, ${isMock}, ${dryRun}, ${useMockAgent ? "MOCK-rules" : config.model}, ${PROMPT_VERSION},
      ${sql().json(agentConfig)}, ${settingsVersion}, now())
    on conflict do nothing returning id`;
  if (!ins[0]) return { skipped: "Ya existe un análisis para este día y tipo" };
  const runId = ins[0].id;
  if(opts.queueOnly)return {runId,pending:true,stopReason:"manual_retry_queued"};

  try {
    return await analyze(runId, exp.id, ai, config, settingsVersion, opts, { dryRun, isMock, useMockAgent, remaining, agentConfig, resumed:!!existing });
  } catch (e) {
    await logError("analysis", e, { runId });
    // One terminal write: the append-only database guard prohibits a later cost correction.
    await sql()`update agent_runs set status='failed',error=${(e as Error).message.slice(0,4000)},finished_at=now(),
      cost_usd=(select coalesce(sum(cost_usd),0) from ai_usage where run_id=${runId}),
      input_tokens=(select coalesce(sum(input_tokens),0) from ai_usage where run_id=${runId}),
      output_tokens=(select coalesce(sum(output_tokens),0) from ai_usage where run_id=${runId}),
      cached_tokens=(select coalesce(sum(cached_tokens),0) from ai_usage where run_id=${runId}),
      cache_write_tokens=(select coalesce(sum(cache_write_tokens),0) from ai_usage where run_id=${runId}),
      reasoning_tokens=(select coalesce(sum(reasoning_tokens),0) from ai_usage where run_id=${runId}),
      response_ids=ARRAY(select distinct x from unnest(coalesce(agent_runs.response_ids,ARRAY[]::text[]) || coalesce((select array_agg(response_id order by id) from ai_usage where run_id=${runId}),ARRAY[]::text[])) as x),
      agent_config=agent_config || jsonb_build_object('workflow_pending',false)
      where id=${runId} and status='running'`;
    throw e;
  }
}

async function analyze(
  runId: string,
  experimentId: string,
  ai: Participant,
  config: ExperimentConfig,
  settingsVersion: number,
  opts: AnalysisOptions,
  f: { dryRun: boolean; isMock: boolean; useMockAgent: boolean; remaining: number; resumed:boolean; agentConfig: Record<string, unknown> & { max_tool_calls: number; max_output_tokens: number; candidates: number; reasoning_effort: string } },
) {
  const universe = await getLatestUniverse(opts.cutoffDate);
  if (!universe) throw new Error("No universe available at the data cutoff");
  const sectorOf = new Map(universe.members.map((m) => [m.symbol, m.sector]));
  const names = new Map(universe.members.map((m) => [m.symbol, m.name]));
  const { rows: screen, fundamentals, prices } = await buildScreen(opts.cutoffDate);

  // Cartera: antes del inicio formal se usa capital virtual pre-inicio (sólo dry-run).
  const ledgerCount = await sql()<{ n: number }[]>`select count(*)::int as n from ledger_entries where participant_id = ${ai.id}`;
  let portfolio: Awaited<ReturnType<typeof portfolioContext>>;
  if (ledgerCount[0].n === 0) {
    const book = replayLedger([{ entry_type: "deposit", symbol: null, qty: null, price: null, amount: ai.initial_capital, occurred_at: "1970-01-01T00:00:00Z" }]);
    portfolio = { as_of_prices: opts.cutoffDate, total_value: ai.initial_capital, cash: ai.initial_capital, cash_weight: 1, realized_pl: 0, unrealized_pl: 0, positions: [], sector_weights: {}, book, valued: { totalValue: ai.initial_capital, positionsValue: 0, unrealizedPl: 0, rows: [] }, note: "Capital virtual previo al inicio formal (dry-run)" } as never;
  } else {
    portfolio = await portfolioContext(ai.id, opts.cutoffDate, sectorOf);
  }
  const holdings = portfolio.positions.map((p) => p.symbol);
  const candidates = selectCandidates(screen, f.agentConfig.candidates, new Set(holdings));
  const holdingRows = screen.filter((r) => holdings.includes(r.symbol));
  const market = await marketContext(opts.cutoffDate);
  const history = await decisionHistory(ai.id, opts.cutoffDate, { limit: 20 });
  const { book: _book, valued: _valued, ...portfolioPublic } = portfolio as typeof portfolio & { book: unknown; valued: unknown };

  const hybrid=profileFor(ai,config)?.methodology==="hybrid";
  const internal=isInternalAgent(ai,config);
  const technical=hybrid?await hybridEvidence([...new Set([...candidates.map(r=>r.symbol),...holdings,"SPY"])],opts.cutoffDate):null;
  const snapshot = {
    ...(hybrid?{methodology:"hybrid-fundamental-led-v1",technical_evidence:technical}:{}),
    data_cutoff: { prices_through: opts.cutoffDate, news_until: new Date().toISOString(), fundamentals_filed_through: opts.cutoffDate },
    trading_date: opts.tradingDate,
    run_type: opts.runType,
    data_sources: sourcesInUse(),
    is_scheduled_rebalance: opts.isScheduledRebalance,
    universe: { as_of: universe.asOf, size: universe.members.length, source: "SSGA SPY + Select Sector SPDR holdings" },
    market,
    portfolio: portfolioPublic,
    holdings_screen: holdingRows.map((r) => compactScreenRow(r, names.get(r.symbol))),
    candidates: candidates.map((r) => compactScreenRow(r, names.get(r.symbol))),
    candidate_selection_note: "Pre-filtro determinístico (valor, calidad, crecimiento, momentum, volatilidad). Podés consultar cualquier otra empresa del universo con screen_universe/get_company_fundamentals.",
    previous_decisions: history,
    budget: { remaining_month_usd: Math.round(f.remaining * 100) / 100 },
  };
  const journal=workflowJournal(runId);
  let inputJson=JSON.stringify(snapshot);
  let toolContext:ToolContext={cutoffDate:opts.cutoffDate,cutoffTs:snapshot.data_cutoff.news_until,participantId:ai.id,screen,names,fundamentals,prices,portfolio:portfolioPublic};
  const persisted=await journal.get("input");
  if(persisted){
    const saved=JSON.parse(persisted) as {inputJson:string;context:Omit<ToolContext,"names"|"fundamentals"|"prices">&{names:[string,string][];fundamentals:Array<[string,ToolContext["fundamentals"] extends Map<string,infer V>?V:never]>;prices:Array<[string,{close:number;date:string}]>}};
    inputJson=saved.inputJson;
    toolContext={...saved.context,names:new Map(saved.context.names),fundamentals:new Map(saved.context.fundamentals),prices:new Map(saved.context.prices)};
    if(toolContext.cutoffDate!==opts.cutoffDate||toolContext.participantId!==ai.id)throw Error("Workflow snapshot identity mismatch");
  }else{
    await journal.put("input",JSON.stringify({inputJson,context:{...toolContext,names:[...names],fundamentals:[...fundamentals],prices:[...prices]}}));
  }
  const inputHash=createHash("sha256").update(inputJson).digest("hex");
  await sql()`update agent_runs set input_snapshot=${sql().json(JSON.parse(inputJson) as never)},input_hash=${inputHash} where id=${runId} and input_hash is null`;

  const limits = {
    maxPosition: config.risk.max_position_weight,
    maxSector: config.risk.max_sector_weight,
    maxPositions: config.risk.max_positions,
    turnoverCap: opts.isScheduledRebalance ? config.risk.max_turnover_rebalance : config.risk.max_turnover_extraordinary,
  };

  let analysis: Analysis | null = null;
  let modelResolved: string | null = null;
  let usage: Usage | null = null;
  let cost = 0;
  let toolCalls: unknown[] = [];
  let responseIds: string[] = [];
  let validationErrors: string[] | null = null;
  let rawOutput: unknown = null;
  let stopReason = "";

  if (f.useMockAgent) {
    analysis = mockAnalysis({ candidates, holdings: portfolio.positions.map((p) => ({ symbol: p.symbol, weight: p.weight ?? 0 })), isScheduledRebalance: opts.isScheduledRebalance, cutoffDate: opts.cutoffDate });
    rawOutput = analysis;
    modelResolved = "MOCK-rules";
    stopReason = "mock";
  } else {
    if(!f.resumed){const check=await verifyModel(config.model);if(!check.ok)throw new Error(`Modelo '${config.model}' no disponible en la cuenta de OpenAI: ${check.error}`);}
    const r = await runInvestmentAgent({
      model: config.model,
      instructions: (hybrid?HYBRID_POLICY+"\n\n":"")+systemPrompt({ runType: opts.runType, isScheduledRebalance: opts.isScheduledRebalance, limits, riskModes:{position:config.risk.position_limit_mode,sector:config.risk.sector_limit_mode,count:config.risk.count_limit_mode}, mandate:profileFor(ai,config)?.risk_profile ? ({"conservative":"Perfil conservador: priorizá preservación de capital, diversificación y menor volatilidad.","moderate":"Perfil moderado: equilibrá crecimiento, diversificación y riesgo de pérdida.","aggressive":"Perfil arriesgado: aceptá mayor volatilidad buscando crecimiento, sin incumplir límites de riesgo."}[profileFor(ai,config)!.risk_profile!] + "\n" + profileFor(ai,config)!.mandate) : profileFor(ai,config)?.mandate }),
      input: `Datos disponibles (JSON). Fecha de corte: ${opts.cutoffDate}.\n${inputJson}`,
      reasoningEffort: f.agentConfig.reasoning_effort as never,
      maxToolCalls: f.agentConfig.max_tool_calls,
      maxOutputTokens: f.agentConfig.max_output_tokens,
      adaptiveOutput: f.agentConfig.adaptive_output===true,
      leanWireV1:f.agentConfig.lean_wire_v1===true,
      maxInputTokens:config.agent.max_input_tokens,
      research:{...config.research,pricing:pricingFor(config.research.model)},
      researchReuseEnabled:f.agentConfig.research_reuse_v1===true,
      loadPriorResearchPlan:async(key)=>{
        const priorId=f.agentConfig.retry_of;
        if(typeof priorId!=="string"||f.dryRun||f.isMock)return null;
        const [prior]=await sql()<{cutoff:string|null}[]>`select input_snapshot->'data_cutoff'->>'news_until' cutoff from agent_runs
          where id=${priorId} and participant_id=${ai.id} and experiment_id=${experimentId} and trading_date=${opts.tradingDate}
          and run_type=${opts.runType} and settings_version=${settingsVersion} and prompt_version=${PROMPT_VERSION} and status='failed'
          and not dry_run and not is_mock and agent_config->>'research_reuse_v1'='true'`;
        if(!prior?.cutoff||!withinRetryWindow(prior.cutoff,toolContext.cutoffTs))return null;
        // A newly published OR newly ingested item anywhere in the universe invalidates the plan.
        const [news]=await sql()<{changed:boolean}[]>`select exists(select 1 from news_items
          where published_at<=${toolContext.cutoffTs} and (published_at>${prior.cutoff} or fetched_at>${prior.cutoff})) changed`;
        if(news?.changed!==false)return null;
        const saved=await workflowJournal(priorId).get(RESEARCH_PLAN_JOURNAL_KEY);
        if(!saved)return null;
        const plan=JSON.parse(saved) as StoredResearchPlan;
        return plan.key===key?plan:null;
      },
      onResearchPlanReused:async()=>{await sql()`update agent_runs set agent_config=agent_config || ${sql().json({research_plan_reused:true} as never)}::jsonb where id=${runId} and status='running'`;},
      maxRunCostUsd: config.budget.max_run_cost_usd,
      remainingMonthlyBudgetUsd: f.remaining,
      pricing: pricingFor(config.model),
      cacheKey: `aal-${ai.id}`,
      committeeReview: (opts.runType === "weekly" || opts.runType === "manual") && env().AI_COMMITTEE_ENABLED === "true",
      toolContext,
      journal,
      onAccepted:async(id,step)=>{
        await linkAgentReservation(runId,step,id);
        await sql()`update agent_runs set agent_config=agent_config || ${sql().json({background_response_id:id} as never)}::jsonb where id=${runId} and status='running'`;
      },
      onRejected:async(step)=>releaseRejectedAgentReservation(runId,step),
       beforePaidRequest:async(worstCaseCost,step)=>{
        const month=monthOf(nyDate());
        await reserveAgentRequest(runId,ai.id,step,month,worstCaseCost,async()=>{
          const latest=await getConfig(experimentId);
          if(latest.version!==settingsVersion||(!f.dryRun&&(latest.config.kill_switch||flags.hardKillSwitch()||!latest.config.agent_enabled)))throw Error("Workflow configuration changed or paused");
          const total=await aiCostForMonth(month);
          const profile=profileFor(ai,latest.config);
          return Math.min(latest.config.budget.monthly_limit_usd-total,profile?profile.monthly_limit_usd-await aiCostForMonth(month,ai.id):Infinity);
        });
      },
      deadline: opts.deadline,
      onCheckpoint: async (progress) => {
        await sql()`update agent_runs set model_resolved = ${progress.modelResolved},
          tool_calls = ${sql().json(progress.toolCalls as never)}, response_ids = ${progress.responseIds},
          input_tokens = ${progress.usage.input_tokens}, cached_tokens = ${progress.usage.cached_tokens},
          cache_write_tokens = ${progress.usage.cache_write_tokens}, output_tokens = ${progress.usage.output_tokens},
          reasoning_tokens = ${progress.usage.reasoning_tokens}, cost_usd = ${progress.costUsd}
          where id = ${runId} and status = 'running' and coalesce(cost_usd,0)<=${progress.costUsd}`;
      },
      onUsage: async (responseId, model, u, c) => {
        await sql()`insert into ai_usage (run_id, participant_id, model, response_id, input_tokens, cached_tokens, cache_write_tokens, output_tokens, reasoning_tokens, cost_usd, pricing)
          values (${runId}, ${ai.id}, ${model}, ${responseId}, ${u.input_tokens}, ${u.cached_tokens}, ${u.cache_write_tokens}, ${u.output_tokens}, ${u.reasoning_tokens}, ${c}, ${sql().json(pricingFor(model) as never)})
          on conflict (response_id) do nothing`;
      },
    });
    analysis = r.analysis;
    modelResolved = r.modelResolved;
    usage = r.usage;
    cost = r.costUsd;
    toolCalls = r.toolCalls;
    responseIds = r.responseIds;
    validationErrors = r.validationErrors;
    rawOutput = r.rawOutput;
    stopReason = r.stopReason;
  }

  // Close the run and persist confirmed usage together. A closed row is intentionally immutable.
  const runUpdate = (status: string, error: string | null) => sql()`
    with accounted as (
      select coalesce(sum(cost_usd),0) cost,coalesce(sum(input_tokens),0) input_count,
        coalesce(sum(output_tokens),0) output_count,coalesce(sum(cached_tokens),0) cached,
        coalesce(sum(cache_write_tokens),0) cache_write,coalesce(sum(reasoning_tokens),0) reasoning,
        coalesce(array_agg(response_id order by id),ARRAY[]::text[]) ids
      from ai_usage where run_id=${runId}
    )
    update agent_runs set status=${status},model_resolved=${modelResolved},output=${sql().json((rawOutput ?? null) as never)},
      output_valid=${analysis != null},validation_errors=${sql().json((validationErrors ?? null) as never)},
      tool_calls=${sql().json(toolCalls as never)},
      response_ids=ARRAY(select distinct x from unnest(coalesce(agent_runs.response_ids,ARRAY[]::text[]) || ${responseIds}::text[] || accounted.ids) as x),
      input_tokens=accounted.input_count,cached_tokens=accounted.cached,cache_write_tokens=accounted.cache_write,
      output_tokens=accounted.output_count,reasoning_tokens=accounted.reasoning,cost_usd=accounted.cost,
      agent_config=agent_config || jsonb_build_object('workflow_pending',false),
      error=${error},finished_at=now()
    from accounted where id=${runId} and status='running'`;

  if(!analysis&&stopReason.startsWith("background_pending:")){
    await sql()`update agent_runs set error=${stopReason},agent_config=agent_config || ${sql().json({workflow_pending:true} as never)}::jsonb where id=${runId} and status='running'`;
    return {runId,pending:true,stopReason};
  }
  if (!analysis) {
    await runUpdate("failed", `Análisis inválido o incompleto: ${stopReason}`);
    console.error("[analysis.terminal]",{runId,participantId:ai.id,stopReason:stopReason.slice(0,400)});
    return { runId, ok: false, stopReason, validationErrors };
  }

  if(opts.deadline&&Date.now()+90_000>=opts.deadline){
    await sql()`update agent_runs set error='background_pending:finalization' where id=${runId} and status='running'`;
    return {runId,pending:true,stopReason:"background_pending:finalization"};
  }
  if(!f.dryRun&&nyDate()!==opts.tradingDate){await runUpdate("failed","Workflow finished outside its original trading date");return {runId,ok:false,stopReason:"stale_trading_date"};}
  if(f.resumed&&fingerprintPortfolio(toolContext.portfolio)!==fingerprintPortfolio(portfolioPublic)){await runUpdate("failed","Portfolio changed while workflow was pending");return {runId,ok:false,stopReason:"portfolio_changed"};}
  if(hybrid&&analysis.decisions.some(d=>d.action==="buy"&&!technical?.[d.symbol.toUpperCase()])){await runUpdate("failed","Compra híbrida sin evidencia técnica al corte");return {runId,ok:false,stopReason:"missing_technical_evidence"};}
  let effectiveRisk:ReturnType<typeof resolveRisk>;
  try { effectiveRisk=resolveRisk(config.risk,analysis.risk_policy,universe.members.length); }
  catch(e) { validationErrors=[(e as Error).message]; analysis=null; await runUpdate("failed","Política de riesgo inválida"); return {runId,ok:false,validationErrors}; }
  const acceptedAnalysis=analysis;
  const decisionIds = new Map(acceptedAnalysis.decisions.map(d=>[d.symbol.toUpperCase(),randomUUID()]));
  // Motor de riesgo determinístico.
  const proposalSymbols = analysis.decisions.map((d) => d.symbol.toUpperCase());
  const priceMap = new Map<string, number>();
  for (const s of new Set([...proposalSymbols, ...holdings])) {
    const p = prices.get(s);
    if (p) priceMap.set(s, p.close);
  }
  const useBroker = !internal && !f.isMock && getBroker().isConfigured();
  const fractionable = await fractionableMap(proposalSymbols, useBroker);
  const month = await aiCostForMonth(monthOf(nyDate()));
  const killSwitch = config.kill_switch || flags.hardKillSwitch();
  const proposals: Proposal[] = analysis.decisions.map((d) => ({
    decisionId: decisionIds.get(d.symbol.toUpperCase())!,
    symbol: d.symbol.toUpperCase(),
    action: d.action,
    targetWeight: d.target_weight,
    extraordinary: d.extraordinary,
  }));
  const state = {
    cash: portfolio.cash,
    holdings: portfolio.positions.map((p) => ({ symbol: p.symbol, qty: p.qty ?? 0, price: p.price ?? 0, sector: p.sector })),
  };
  const risk = evaluateProposals(state, proposals, {
    config: effectiveRisk,
    universe: new Map(universe.members.map((m) => [m.symbol, { sector: m.sector }])),
    prices: priceMap,
    isScheduledRebalance: opts.isScheduledRebalance,
    killSwitch,
    agentEnabled: config.agent_enabled,
    budgetExceeded: !f.useMockAgent && month >= config.budget.monthly_limit_usd,
    turnover30d: await turnoverLast30d(ai.id, portfolio.total_value),
    fractionable: (s) => fractionable.get(s) ?? false,
  });

  let ordersCreated = 0;
  // All decisions, risk evaluations, pending paper orders and terminal status commit together.
  await sql().begin(async tx=>{
    const [locked]=await tx<{status:string}[]>`select status from agent_runs where id=${runId} for update`;
    if(locked?.status!=="running")throw Error("Workflow already finalized");
    const [latest]=await tx<{version:number}[]>`select version from settings_versions where experiment_id=${experimentId} order by version desc limit 1`;
    if(latest?.version!==settingsVersion)throw Error("Settings changed before finalization");
    await tx`update agent_runs set agent_config=agent_config || ${tx.json({effective_risk:effectiveRisk,workflow_pending:false} as never)}::jsonb where id=${runId}`;
  for (const d of acceptedAnalysis.decisions) {
    const symbol = d.symbol.toUpperCase();
    const px = prices.get(symbol);
    const cur = portfolio.positions.find((p) => p.symbol === symbol)?.weight ?? 0;
    await tx`
      insert into decisions (id, run_id, participant_id, trading_date, symbol, action, target_weight, current_weight, reference_price, reference_price_as_of,
        thesis, intrinsic_value_low, intrinsic_value_high, valuation_method, uncertainty, conviction, risks, horizon, invalidation_conditions,
        sources, extraordinary, extraordinary_reason, is_mock, dry_run)
      values (${decisionIds.get(symbol)!}, ${runId}, ${ai.id}, ${opts.tradingDate}, ${symbol}, ${d.action}, ${d.target_weight}, ${cur}, ${px?.close ?? null}, ${px ? `${px.date}T21:00:00Z` : null},
        ${d.thesis}, ${d.intrinsic_value_low}, ${d.intrinsic_value_high}, ${d.valuation_method}, ${d.uncertainty}, ${d.conviction},
        ${tx.json({ risks: d.risks, opportunity_cost: d.opportunity_cost } as never)}, ${d.horizon}, ${tx.json(d.invalidation_conditions)},
        ${tx.json(d.sources)}, ${d.extraordinary}, ${d.extraordinary_reason}, ${f.isMock}, ${f.dryRun})
      `;
  }
  for (const t of acceptedAnalysis.thesis_reviews) {
    await tx`insert into thesis_reviews (run_id, participant_id, decision_id, symbol, verdict, explanation, factors, lesson)
      values (${runId}, ${ai.id}, (select id from decisions where id::text=${t.decision_reference??''} and participant_id=${ai.id} limit 1),
        ${t.symbol.toUpperCase()}, ${t.verdict}, ${t.explanation}, ${tx.json(t.factors)}, ${t.lesson})`;
  }

  for (const ev of risk.evaluations) {
    const [re] = await tx<{ id: string }[]>`
      insert into risk_evaluations (decision_id, run_id, settings_version, approved, side, proposed_notional, approved_notional, approved_qty, reasons, checks)
      values (${ev.decisionId}, ${runId}, ${settingsVersion}, ${ev.approved}, ${ev.side}, ${Math.round(ev.proposedNotional * 100) / 100},
        ${ev.order?.notional ?? null}, ${ev.order?.qty ?? null}, ${tx.json(ev.reasons as never)}, ${tx.json(ev.checks as never)})
      returning id`;
    if (ev.order && !f.dryRun) {
      const o = ev.order;
      // Compras fraccionables: por monto (notional). Ventas y no fraccionables: por cantidad.
      const byQty = o.side === "sell" || !(fractionable.get(o.symbol) ?? false);
      await tx`insert into orders (experiment_id, participant_id, decision_id, risk_evaluation_id, client_order_id, broker, symbol, side,
          notional, qty, reference_price, status, is_mock)
        values (${experimentId}, ${ai.id}, ${o.decisionId}, ${re.id}, ${clientOrderId(o.decisionId, o.side)}, ${f.dryRun ? "dry_run" : internal?"internal_paper":getBroker().id},
          ${o.symbol}, ${o.side}, ${byQty ? null : o.notional}, ${byQty ? o.qty : null}, ${o.price}, ${f.dryRun ? "dry_run" : "pending"}, ${f.isMock})
        on conflict (client_order_id) do nothing`;
      ordersCreated++;
    }
  }

    await tx`update agent_runs set status='succeeded',model_resolved=${modelResolved},output=${tx.json((rawOutput??null) as never)},output_valid=true,
      validation_errors=${tx.json((validationErrors??null) as never)},tool_calls=${tx.json(toolCalls as never)},response_ids=${responseIds},
      input_tokens=${usage?.input_tokens??0},cached_tokens=${usage?.cached_tokens??0},cache_write_tokens=${usage?.cache_write_tokens??0},
      output_tokens=${usage?.output_tokens??0},reasoning_tokens=${usage?.reasoning_tokens??0},cost_usd=${cost},error=null,finished_at=now() where id=${runId}`;
  });
  if(!f.dryRun&&!f.isMock)console.info("[agent.analysis.completed]",{agent:ai.slug,runId,tradingDate:opts.tradingDate,ordersCreated});
  return {
    runId,
    ok: true,
    dryRun: f.dryRun,
    isMock: f.isMock,
    decisions: analysis.decisions.length,
    approvedOrders: risk.approvedOrders.length,
    rejected: risk.evaluations.filter((e) => !e.approved).length,
    ordersCreated,
    costUsd: cost,
    modelResolved,
  };
}

/** Owner-requested retry, not a blind provider POST or a replay of broker orders.
 * Create a fresh scheduled workflow for the same current session. Cron resumes it.
 */
export async function queueAnalysisRetry(runId:string,actor:string){
 const exp=await getCurrentExperiment(),today=nyDate();
 if(!exp||exp.status!=="active"||exp.is_mock||flags.hardKillSwitch())throw Error("Experimento paper no habilitado");
 const session=await tradingDayInfo(today);
 if(!session||nyMinutes()>parseHHMM(session.close)-60)throw Error("La sesión ya no admite un nuevo análisis; esperá la próxima ventana");
 const {config}=await getConfig(exp.id);
 if(config.kill_switch||!config.agent_enabled||config.execution_mode!=="paper")throw Error("Agentes pausados");
 const [failed]=await sql()<{participant_id:string;trading_date:string;run_type:AnalysisOptions["runType"];agent_config:Record<string,unknown>}[]> `select participant_id,trading_date::text,run_type,agent_config from agent_runs where id=${runId} and experiment_id=${exp.id} and status='failed' and not is_mock and not dry_run`;
 if(!failed||failed.trading_date!==today||!["daily","weekly","monthly"].includes(failed.run_type))throw Error("Sólo se puede reintentar un análisis programado fallido de la sesión vigente");
 const ai=eligibleAgents(await getParticipants(exp.id),config,today).find(p=>p.id===failed.participant_id);
 if(!ai)throw Error("Agente no elegible");
 return withAgentExecution(ai.id,async()=>{
   const [latest]=await sql()<{id:string;status:string}[]> `select id,status from agent_runs where experiment_id=${exp.id} and participant_id=${ai.id} and not is_mock and not dry_run order by started_at desc,id desc limit 1`;
   if(latest?.id!==runId||latest.status!=="failed")throw Error("La ejecución ya cambió; actualizá el listado");
   const [running]=await sql()`select 1 from agent_runs where participant_id=${ai.id} and status='running' limit 1`;
   if(running)throw Error("El agente tiene otra ejecución en curso");
   const [orders]=await sql()`select 1 from orders o where not o.is_mock and o.participant_id=${ai.id} and (o.status in ('pending','submitted','accepted','partially_filled') or exists(select 1 from decisions d where d.id=o.decision_id and d.run_id=${runId})) limit 1`;
   if(orders)throw Error("Hay órdenes que requieren conciliación; no se reintenta el análisis");
   const unsettled=await sql()<{response_id:string|null}[]>`select c.value->>'responseId' response_id from data_cache c where c.source='ai-budget-reservation-v1' and c.key like ${"budget:agent:"+runId+":%"} and not exists(select 1 from ai_usage u where u.run_id=${runId} and u.response_id=c.value->>'responseId')`;
   if(unsettled.some(row=>!row.response_id))throw Error("Hay una solicitud de IA sin identificador verificable; no se duplica el consumo");
   // Only GET an accepted response; never reopen a terminal run or send a new generation before conciliating it.
   const deadline=Date.now()+90_000;
   for(const row of unsettled){
     const settled=await retrieveSettledResponse(row.response_id!,deadline);
     const p=pricingFor(settled.model),u=settled.usage,c=costUsd(u,p);
     await sql()`insert into ai_usage (run_id,participant_id,model,response_id,input_tokens,cached_tokens,cache_write_tokens,output_tokens,reasoning_tokens,cost_usd,pricing)
       values (${runId},${ai.id},${settled.model},${settled.id},${u.input_tokens},${u.cached_tokens},${u.cache_write_tokens},${u.output_tokens},${u.reasoning_tokens},${c},${sql().json(p as never)}) on conflict(response_id) do nothing`;
   }
   const [prep]=await sql()<{status:string}[]> `select status from job_runs where job='prepare' and run_key=${today}`;
   if(prep?.status!=="succeeded")throw Error("La preparación de datos de hoy todavía no terminó");
   const cutoff=previousTradingDay(await calendarAround(today),today);
   if(!cutoff)throw Error("No hay cierre previo verificable");
   return runAnalysisFor(ai,{runType:failed.run_type,tradingDate:today,cutoffDate:cutoff,isScheduledRebalance:failed.agent_config.is_scheduled_rebalance===true,actor,retryOf:runId,queueOnly:true});
 });
}
