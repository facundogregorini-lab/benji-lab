import {betaOwner} from "@/lib/auth/beta";
import {technicalAgents} from "@/lib/technical/monitor";
import {saveJohnPolicy} from "../agents/technical-actions";
import { requireAdmin } from "@/lib/auth/server";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment, getParticipants } from "@/lib/data/repo";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, CardBody, CardHeader, Input, Label, PageHeader, Select } from "@/components/ui";
import type { ExperimentConfig } from "@/lib/experiment/config";
import { nyDate } from "@/lib/calendar/time";
import {
  saveAgentCostPolicyAction,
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
export default async function SettingsPage() {
  const viewer=await requireAdmin();
  const johns=!viewer.devBypass&&await betaOwner(viewer.email)?await technicalAgents():[];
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
        {johns.map(john=><Card key={john.id} id={john.id==="john"?"john-policy":"policy-"+john.id} className="xl:col-span-2"><CardHeader title={john.name+" · Política de IA"} description="Administración. La revisión comparte el presupuesto global del experimento. Usa carteras internas simuladas, sin enviar órdenes al bróker."/><CardBody><ActionForm action={saveJohnPolicy} submit="Guardar política"><input type="hidden" name="agent_id" value={john.id}/><Check name="ai_enabled" defaultChecked={john.ai_enabled} label="Habilitar evaluación de IA" hint="Evaluación prospectiva habilitable sin backtest; se recomienda validación histórica paralela."/><div className="mt-3 grid gap-3 sm:grid-cols-3"><Field label="Modelo decisor"><Select name="model" defaultValue={john.model??c.model}><option value="gpt-6.3-astra">GPT-6.3 Astra</option><option value="gpt-6.2-astra">GPT-6.2 Astra (anterior)</option><option value="gpt-6.2-sol">Sol</option></Select></Field><Field label="Esfuerzo de razonamiento"><Select name="effort" defaultValue={john.reasoning_effort??c.reasoning_effort_daily}>{EFFORTS.map(e=><option key={e} value={e}>{e}</option>)}</Select></Field><Field label="Tope mensual USD"><Input name="monthly" type="number" min={0} max={30} step={.01} required defaultValue={john.monthly_limit_usd}/></Field><Field label="Tope por análisis USD"><Input name="run" type="number" min={.01} max={2.5} step={.01} required defaultValue={john.max_run_usd}/></Field></div></ActionForm></CardBody></Card>)}
        <Card className="xl:col-span-2"><CardHeader title="Políticas de IA por agente" description="Sólo administración. Los perfiles activos conservan su política versionada; configurá los borradores antes de activarlos."/><CardBody className="space-y-4">{c.agent_profiles.map(p=><div key={p.id} className="rounded-xl border border-border p-4"><p className="mb-3 font-semibold">{p.name} · {p.status==="active"?"Activo":"Borrador"}</p>{p.status==="draft"?<ActionForm action={saveAgentCostPolicyAction} submit="Guardar política"><input type="hidden" name="profile_id" value={p.id}/><div className="grid gap-3 sm:grid-cols-3"><Field label="Modelo decisor"><Input name="model" defaultValue={p.model} required/></Field><Field label="Tope mensual USD"><Input type="number" name="agent_monthly_limit_usd" min={.01} max={30} step={.01} defaultValue={p.monthly_limit_usd} required/></Field><Field label="Tope por análisis USD"><Input type="number" name="max_run_cost_usd" min={.01} max={5} step={.01} defaultValue={p.max_run_cost_usd} required/></Field></div></ActionForm>:<p className="text-sm text-muted">{p.model} · USD {p.monthly_limit_usd}/mes · USD {p.max_run_cost_usd}/análisis</p>}</div>)}{!c.agent_profiles.length&&<p className="text-sm text-muted">Creá un borrador en Agentes de inversión para asignarle una política.</p>}</CardBody></Card>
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
                  <Field label="Modelo investigador"><Select name="research_model" defaultValue={c.research.model}><option value="gpt-6.2-sol">GPT-6.2 Sol</option><option value="gpt-6.3-astra">GPT-6.3 Astra</option><option value="gpt-6.2-astra">GPT-6.2 Astra (anterior)</option></Select></Field>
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
