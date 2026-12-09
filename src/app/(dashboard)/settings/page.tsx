import { requireAdmin } from "@/lib/auth/server";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment, getParticipants } from "@/lib/data/repo";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, CardBody, CardHeader, Input, Label, PageHeader, Select } from "@/components/ui";
import { colorFor } from "@/lib/dashboard/competition";
import { nyDate } from "@/lib/calendar/time";
import {
  addParticipantAction,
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
        <Card id="participantes">
          <CardHeader title="Participantes" description="Cada uno arranca con USD 10.000 y las mismas reglas de riesgo. El S&P 500 es la referencia." />
          <CardBody className="space-y-4">
            <ul className="space-y-1.5 text-[13px]">
              {competitors.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colorFor(p.color_slot) }} />
                  <span className="font-medium">{p.display_name}</span>
                  <span className="text-muted">{p.kind === "human" ? "manual" : p.model}</span>
                  {p.start_date && <span className="text-[11px] text-muted">desde {p.start_date}</span>}
                </li>
              ))}
            </ul>
            <ActionForm action={addParticipantAction} submit="Agregar">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Tipo">
                  <Select name="kind" defaultValue="ai_agent">
                    <option value="ai_agent">Modelo de IA (OpenAI)</option>
                    {!human && <option value="human">Mi portfolio (manual)</option>}
                  </Select>
                </Field>
                <Field label="ID exacto del modelo" hint="Se verifica contra la API">
                  <Input name="model" placeholder="gpt-6.2-sol" />
                </Field>
                <Field label="Nombre visible (opcional)">
                  <Input name="display_name" placeholder="GPT-6.2 Sol" />
                </Field>
              </div>
            </ActionForm>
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
              <p className="text-[13px] text-muted">Primero agregá “Mi portfolio” en Participantes.</p>
            )}
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Reglas del experimento" description="El modelo no puede modificar estos valores. Con el experimento activo, cada cambio exige un motivo." />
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
                  <Field label="Máx. por activo %"><Input name="max_position_weight" type="number" step="0.5" defaultValue={c.risk.max_position_weight * 100} /></Field>
                  <Field label="Máx. por sector %"><Input name="max_sector_weight" type="number" step="0.5" defaultValue={c.risk.max_sector_weight * 100} /></Field>
                  <Field label="Máx. posiciones"><Input name="max_positions" type="number" step="1" defaultValue={c.risk.max_positions} /></Field>
                  <Field label="Turnover rebalanceo %"><Input name="max_turnover_rebalance" type="number" step="1" defaultValue={c.risk.max_turnover_rebalance * 100} /></Field>
                  <Field label="Turnover extraordinario %"><Input name="max_turnover_extraordinary" type="number" step="1" defaultValue={c.risk.max_turnover_extraordinary * 100} /></Field>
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
