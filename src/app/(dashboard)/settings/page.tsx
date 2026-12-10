import { requireAdmin } from "@/lib/auth/server";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment, getParticipants } from "@/lib/data/repo";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, CardBody, CardHeader, Input, Label, PageHeader, Select } from "@/components/ui";
import { colorFor } from "@/lib/dashboard/competition";
import type { AgentProfile, ExperimentConfig } from "@/lib/experiment/config";
import { nyDate } from "@/lib/calendar/time";
import {
  saveAgentProfileAction,
  activateAgentAction,
  cancelOpenOrdersAction,
  createExperimentAction,
  dryRunAnalysisAction,
  manualOrderAction,
  runJobAction,
  saveSettingsAction,
  startExperimentAction,
  toggleKillSwitchAction,
} from "./actions";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <Label>{label}</Label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function Check({ label, hint, ...p }: { label: string; hint?: string } & React.ComponentProps<"input">) {
  return (
    <label className="flex items-start gap-2 text-[13px]">
      <input type="checkbox" className="mt-0.5" {...p} />
      <span>
        {label}
        {hint && <span className="block text-[11px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function ConcentrationFields({risk}:{risk:ExperimentConfig["risk"]}){
 return <>
 <Field label="Peso máximo por activo (%)" hint="Sólo se aplica el número si elegís Fijo."><Select name="position_limit_mode" defaultValue={risk.position_limit_mode??"fixed"}><option value="fixed">Fijo</option><option value="model">Definido por Astra</option></Select><Input className="mt-2" name="max_position_weight" type="number" min={1} max={100} step={.5} required defaultValue={risk.max_position_weight*100}/></Field>
 <Field label="Peso máximo por sector (%)" hint="Sólo se aplica el número si elegís Fijo."><Select name="sector_limit_mode" defaultValue={risk.sector_limit_mode??"fixed"}><option value="fixed">Fijo</option><option value="model">Definido por Astra</option></Select><Input className="mt-2" name="max_sector_weight" type="number" min={5} max={100} step={.5} required defaultValue={risk.max_sector_weight*100}/></Field>
 <Field label="Cantidad máxima de activos" hint="Sólo se aplica el número si elegís Fijo."><Select name="count_limit_mode" defaultValue={risk.count_limit_mode??"fixed"}><option value="fixed">Fijo</option><option value="model">Definido por Astra</option></Select><Input className="mt-2" name="max_positions" type="number" min={1} max={600} step={1} required defaultValue={risk.max_positions}/></Field>
 </>;
}
function ProfileFields({config,profile}:{config:ExperimentConfig;profile?:AgentProfile}){
 const risk=profile?.risk??config.risk;
 return <div className="space-y-3">
 {profile&&<input type="hidden" name="profile_id" value={profile.id}/>}
 <div className="grid gap-3 sm:grid-cols-2">
 <Field label="Nombre del agente"><Input name="name" required minLength={2} maxLength={60} defaultValue={profile?.name??""} placeholder="Valor y calidad"/></Field>
 <Field label="Modelo"><Input name="model" required defaultValue={profile?.model??config.model} maxLength={120}/></Field></div>
 <Field label="Mandato de inversión" hint="Objetivo, criterios de selección, horizonte y condiciones para comprar o vender. No incluyas credenciales."><textarea name="mandate" required minLength={10} maxLength={6000} rows={5} defaultValue={profile?.mandate??""} className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-base" placeholder="Definí las reglas de esta estrategia..."/></Field>
 <div className="grid grid-cols-2 gap-3">
 <ConcentrationFields risk={risk}/>
 <Field label="Análisis"><Select name="analysis_frequency" defaultValue={profile?.analysis_frequency??config.analysis_frequency}><option value="daily">Diario</option><option value="weekly_only">Semanal</option></Select></Field>
 <Field label="Tope mensual del agente (USD)"><Input name="agent_monthly_limit_usd" type="number" required min={.01} max={30} step={.01} defaultValue={profile?.monthly_limit_usd??10}/></Field>
 <Field label="Tope IA por análisis (USD)"><Input name="max_run_cost_usd" type="number" required min={.01} max={2.5} step={.01} defaultValue={profile?.max_run_cost_usd??1}/></Field>
 <Field label="Rebalanceo"><Select name="rebalance_frequency" defaultValue={profile?.rebalance_frequency??config.rebalance_frequency}><option value="weekly">Semanal</option><option value="biweekly">Quincenal</option><option value="monthly">Mensual</option></Select></Field>
 </div></div>;
}
export default async function SettingsPage() {
  await requireAdmin();
  const exp = await getCurrentExperiment();
  if (!exp) {
    return (
      <>
        <PageHeader title="Configuración" />
        <Card>
          <CardBody>
            <p className="mb-2 text-[13px] text-muted">No hay experimento. Crealo en borrador (sólo dry-run hasta que lo inicies).</p>
            <ActionForm action={createExperimentAction} submit="Crear experimento" variant="primary" />
          </CardBody>
        </Card>
      </>
    );
  }
  const { config: c, version } = await getConfig(exp.id);
  const parts = await getParticipants(exp.id);
  const human = parts.find((p) => p.kind === "human");
  const competitors = parts.filter((p) => p.kind !== "passive_benchmark");

  return (
    <>
      <PageHeader
        title="Configuración"
        description={`Versión ${version} · cada cambio queda registrado y versionado. El trading real no existe en esta app: sólo Alpaca paper.`}
        right={
          <ActionForm
            action={toggleKillSwitchAction}
            submit={c.kill_switch ? "Desactivar kill switch" : "Activar kill switch"}
            variant={c.kill_switch ? "secondary" : "danger"}
            confirm={c.kill_switch ? "¿Reanudar el envío de órdenes?" : "¿Detener todo envío de órdenes?"}
          />
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card id="participantes" className="xl:col-span-2">
          <CardHeader title="Agentes de inversión" description="El agente define el mandato y las reglas; el modelo es el motor de IA. Cada agente activo tiene mandato, calendario, riesgo y una cuenta paper dedicada."/>
          <CardBody className="space-y-4">
            {competitors.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><div className="flex items-center gap-3"><span className="h-3 w-3 rounded-full" style={{background:colorFor(p.color_slot)}}/><div><p className="font-semibold">{p.slug==="ai-main"?"Estrategia fundamental":p.display_name}</p><p className="mt-1 text-sm text-muted">{p.slug==="ai-main"?c.model:p.model??"Manual"} · {p.start_date??"Sin fecha"}</p>{c.agent_profiles.find(a=>a.id===p.id&&a.status==="active")&&<details className="mt-2 max-w-xl text-sm text-muted"><summary className="cursor-pointer">Ver mandato y límites</summary><p className="mt-2 whitespace-pre-wrap">{c.agent_profiles.find(a=>a.id===p.id)?.mandate}</p></details>}</div></div><Badge tone={p.active?"pos":"neutral"}>{p.active?"Activo":"Inactivo"}</Badge></div>)}
            {c.agent_profiles.filter(profile=>profile.status==="draft").map(profile=><details key={profile.id} className="rounded-xl border border-border p-4"><summary className="cursor-pointer"><span className="font-semibold">{profile.name}</span><span className="ml-2 text-sm text-muted">· {profile.model} · Borrador</span></summary><div className="mt-4"><ActionForm action={saveAgentProfileAction} submit="Guardar cambios"><ProfileFields config={c} profile={profile}/></ActionForm><div className="mt-4 border-t border-border pt-4"><ActionForm action={activateAgentAction} submit="Activar agente paper" confirm="¿Activar esta estrategia con USD 10.000 virtuales en su cuenta paper independiente?"><input type="hidden" name="profile_id" value={profile.id}/><Field label="Cuenta paper dedicada"><Select name="account_slot">{[2,3,4].filter(slot=>!c.agent_profiles.some(p=>p.status==="active"&&p.account_slot===slot)).map(slot=><option key={slot} value={slot}>Cuenta {slot}</option>)}</Select></Field><p className="mt-2 text-sm text-muted">Configurá ALPACA_PAPER_N_KEY_ID y ALPACA_PAPER_N_SECRET_KEY en Vercel (N = número de cuenta). Se verifica identidad y saldo antes de activar.</p></ActionForm></div></div></details>)}
            <details className="rounded-xl border border-border p-4"><summary className="cursor-pointer font-semibold">+ Nueva estrategia</summary><div className="mt-4"><ActionForm action={saveAgentProfileAction} submit="Guardar borrador" variant="primary"><ProfileFields config={c}/></ActionForm></div></details>
            <p className="text-sm text-muted">La estrategia activa conserva su cartera e historial. Los borradores no se analizan, no aparecen como rendimiento y no consumen presupuesto de IA. La activación comprueba una cuenta paper independiente y tarifas verificadas. Los mandatos activos son inmutables. Cada agente tiene un tope propio, subordinado al presupuesto global.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Orden manual · Mi portfolio"
            description="Indicás el peso objetivo; pasa por el mismo motor de riesgo que la IA y se ejecuta en Alpaca paper."
          />
          <CardBody>
            {human ? (
              <ActionForm action={manualOrderAction} submit="Enviar al motor de riesgo" variant="primary">
                <input type="hidden" name="participant_id" value={human.id} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Ticker (S&P 500)">
                    <Input name="symbol" required placeholder="MSFT" className="uppercase" />
                  </Field>
                  <Field label="Peso objetivo %" hint="0 = vender todo">
                    <Input name="target_weight" type="number" min={0} max={100} step="0.5" required defaultValue={5} />
                  </Field>
                  <Field label="Tesis / nota">
                    <Input name="note" maxLength={2000} placeholder="Por qué" />
                  </Field>
                </div>
              </ActionForm>
            ) : (
              <p className="text-[13px] text-muted">La cartera manual requiere una cuenta de ejecución aislada.</p>
            )}
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Reglas del experimento" description="Los límites fijos son inmutables; Astra puede definir sólo los límites expresamente delegados. Cada cambio exige un motivo." />
          <CardBody>
            <ActionForm action={saveSettingsAction} submit="Guardar nueva versión" variant="primary">
              <div className="grid gap-x-6 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-2.5">
                  <Check name="agent_enabled" defaultChecked={c.agent_enabled} label="Agente habilitado" />
                  <Check name="kill_switch" defaultChecked={c.kill_switch} label="Kill switch" hint="Bloquea todo envío de órdenes" />
                  <Field label="Modo de ejecución" hint={exp.status !== "active" ? "Dry-run hasta iniciar el experimento" : "No existe modo real"}>
                    <Select name="execution_mode" defaultValue={c.execution_mode} disabled={exp.status !== "active"}>
                      <option value="dry_run">Dry-run (no envía)</option>
                      <option value="paper">Alpaca paper</option>
                    </Select>
                  </Field>
                </div>
                <div className="space-y-2.5">
                  <Field label="Modelo principal">
                    <Input name="model" defaultValue={c.model} />
                  </Field>
                  <Field label="Esfuerzo de razonamiento diario">
                    <Select name="reasoning_effort_daily" defaultValue={c.reasoning_effort_daily}>{EFFORTS.map((e) => <option key={e}>{e}</option>)}</Select>
                  </Field>
                  <Field label="Esfuerzo semanal">
                    <Select name="reasoning_effort_weekly" defaultValue={c.reasoning_effort_weekly}>{EFFORTS.map((e) => <option key={e}>{e}</option>)}</Select>
                  </Field>
                </div>
                <div className="space-y-2.5">
                  <Field label="Análisis">
                    <Select name="analysis_frequency" defaultValue={c.analysis_frequency}>
                      <option value="daily">Diario</option>
                      <option value="weekly_only">Sólo semanal</option>
                    </Select>
                  </Field>
                  <Field label="Rebalanceo">
                    <Select name="rebalance_frequency" defaultValue={c.rebalance_frequency}>
                      <option value="weekly">Semanal</option>
                      <option value="biweekly">Quincenal</option>
                      <option value="monthly">Mensual</option>
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Presupuesto IA/mes USD"><Input name="monthly_limit_usd" type="number" step="1" min={0} defaultValue={c.budget.monthly_limit_usd} /></Field>
                    <Field label="Máx. por corrida USD"><Input name="max_run_cost_usd" type="number" step="0.1" min={0.01} defaultValue={c.budget.max_run_cost_usd} /></Field>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 self-start">
                  <ConcentrationFields risk={c.risk}/>
                  <Field label="Turnover rebalanceo %"><Input name="max_turnover_rebalance" type="number" step="1" defaultValue={c.risk.max_turnover_rebalance * 100} /></Field>
                  <Field label="Turnover extraordinario %"><Input name="max_turnover_extraordinary" type="number" step="1" defaultValue={c.risk.max_turnover_extraordinary * 100} /></Field>
                </div>
              </div>
              <div className="mt-6 border-t border-border pt-5">
                <h3 className="text-base font-semibold">Investigación y presupuesto de contexto</h3>
                <p className="mt-1 text-sm text-muted">El investigador prepara evidencia; el decisor conserva el contexto original y puede consultar cualquier herramienta. Ambos comparten el tope por análisis.</p>
                <div className="mt-4"><Check name="research_enabled" defaultChecked={c.research.enabled} label="Habilitar investigador independiente" hint="Sólo prepara consultas, no recomienda órdenes."/></div>
                <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <Field label="Modelo investigador"><Select name="research_model" defaultValue={c.research.model}><option value="gpt-6.2-sol">GPT-6.2 Sol</option><option value="gpt-6.2-astra">GPT-6.2 Astra</option></Select></Field>
                  <Field label="Esfuerzo investigador"><Select name="research_effort" defaultValue={c.research.reasoning_effort}>{EFFORTS.map(e=><option key={e}>{e}</option>)}</Select></Field>
                  <Field label="Salida investigador (tokens)"><Input name="research_output_tokens" type="number" min={1000} max={12000} required defaultValue={c.research.max_output_tokens}/></Field>
                  <Field label="Consultas investigador"><Input name="research_tool_calls" type="number" min={1} max={30} required defaultValue={c.research.max_tool_calls}/></Field>
                  <Field label="Máx. evidencia (caracteres)"><Input name="research_evidence_chars" type="number" min={4000} max={80000} required defaultValue={c.research.max_evidence_chars}/></Field>
                  <Field label="Presupuesto investigador (%)"><Input name="research_budget_pct" type="number" min={5} max={50} required defaultValue={c.research.budget_fraction*100}/></Field>
                  <Field label="Entrada máxima decisor (tokens)"><Input name="max_input_tokens" type="number" min={10000} max={120000} required defaultValue={c.agent.max_input_tokens}/></Field>
                  <Field label="Salida máxima decisor (tokens)"><Input name="max_output_tokens" type="number" min={1000} max={128000} required defaultValue={c.agent.max_output_tokens}/></Field>
                  <Field label="Consultas decisor diarias"><Input name="max_tool_calls_daily" type="number" min={0} max={60} required defaultValue={c.agent.max_tool_calls_daily}/></Field>
                  <Field label="Consultas decisor semanales"><Input name="max_tool_calls_weekly" type="number" min={0} max={80} required defaultValue={c.agent.max_tool_calls_weekly}/></Field>
                </div>
              </div>
              <div className="mt-4 max-w-xl">
                <Field label={`Motivo del cambio${exp.status === "active" ? " (obligatorio)" : ""}`}>
                  <Input name="reason" maxLength={500} />
                </Field>
              </div>
            </ActionForm>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Inicio del experimento" description="Irreversible: fija la fecha de inicio, deposita USD 10.000 virtuales por participante y pasa a modo paper." />
          <CardBody>
            {exp.status === "draft" ? (
              <ActionForm action={startExperimentAction} submit="Iniciar experimento" variant="danger">
                {(!flags.hasAlpaca() || !flags.hasOpenAI()) && <p className="mb-2 text-xs text-warn">Faltan credenciales de Alpaca u OpenAI: no se puede iniciar.</p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Fecha de inicio (día hábil)"><Input name="start_date" type="date" min={nyDate()} required /></Field>
                  <Field label="Escribí INICIAR"><Input name="confirm" autoComplete="off" required /></Field>
                </div>
              </ActionForm>
            ) : (
              <p className="text-[13px]">
                Estado: <Badge tone="pos">{exp.status}</Badge> desde {exp.start_date}
              </p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Rutinas" description="Se ejecutan solas por cron (horario de Nueva York). Acá podés forzarlas; hay límite de una por minuto." />
          <CardBody className="space-y-4">
            <ActionForm action={runJobAction} submit="Ejecutar rutina">
              <Select name="job" defaultValue="prepare" className="max-w-xs">
                <option value="prepare">prepare · datos de mercado</option>
                <option value="analyze">analyze · análisis IA</option>
                <option value="execute">execute · enviar órdenes paper</option>
                <option value="close">close · cierre, snapshots, conciliación</option>
                <option value="monthly">monthly · informe mensual</option>
              </Select>
            </ActionForm>
            <div className="flex flex-wrap gap-6 border-t border-border pt-4">
              <ActionForm action={dryRunAnalysisAction} submit="Análisis de prueba (dry-run)" />
              <ActionForm action={cancelOpenOrdersAction} submit="Cancelar órdenes abiertas" variant="danger" confirm="¿Cancelar todas las órdenes abiertas en Alpaca paper?" />
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
