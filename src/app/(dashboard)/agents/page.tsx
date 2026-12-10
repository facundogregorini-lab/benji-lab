import Link from "next/link";
import {StrategyType} from "@/components/strategy-type";
import {createTechnicalAgent} from "./technical-actions";
import {technicalAgents} from "@/lib/technical/monitor";
import {betaOwner} from "@/lib/auth/beta";
import {requireAdmin} from "@/lib/auth/server";
import {getConfig,getCurrentExperiment,getParticipants} from "@/lib/data/repo";
import {ActionForm} from "@/components/action-form";
import {Badge,Card,CardBody,CardHeader,Input,Label,PageHeader,Select} from "@/components/ui";
import {colorFor} from "@/lib/dashboard/competition";
import type {AgentProfile,ExperimentConfig} from "@/lib/experiment/config";
import {saveAgentProfileAction,activateAgentAction} from "../settings/actions";
import {MandateField} from "@/components/mandate-field";
function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <Label>{label}</Label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-muted">{hint}</p>}
    </div>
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
 {profile&&<><input type="hidden" name="profile_id" value={profile.id}/><input type="hidden" name="methodology" value={profile.methodology??"fundamental"}/></>}
 <div className="grid gap-3 sm:grid-cols-2">
 <Field label="Nombre del agente"><Input name="name" required minLength={2} maxLength={60} defaultValue={profile?.name??""} placeholder="Valor y calidad"/></Field>
 <Field label="Perfil de riesgo"><Select name="risk_profile" defaultValue={profile?.risk_profile??"moderate"}><option value="conservative">Conservador</option><option value="moderate">Moderado</option><option value="aggressive">Arriesgado</option></Select></Field></div>
 <MandateField initial={profile?.mandate??""}/>
 <div className="grid grid-cols-2 gap-3">
 <ConcentrationFields risk={risk}/>
 <Field label="Análisis"><Select name="analysis_frequency" defaultValue={profile?.analysis_frequency??config.analysis_frequency}><option value="daily">Diario</option><option value="weekly_only">Semanal</option></Select></Field>
 <Field label="Rebalanceo"><Select name="rebalance_frequency" defaultValue={profile?.rebalance_frequency??config.rebalance_frequency}><option value="weekly">Semanal</option><option value="biweekly">Quincenal</option><option value="monthly">Mensual</option></Select></Field>
 </div></div>;
}

export default async function AgentsPage(){
 const viewer=await requireAdmin();
 const showJohn=!viewer.devBypass&&await betaOwner(viewer.email);
 const johns=showJohn?await technicalAgents():[];
 const exp=await getCurrentExperiment();if(!exp)return <PageHeader title="Agentes de inversión" description="Primero configurá el experimento."/>;
 const {config:c}=await getConfig(exp.id);const competitors=(await getParticipants(exp.id)).filter(p=>p.kind!=="passive_benchmark");
 return <><PageHeader title="Agentes de inversión" description="Definí estrategias, perfil de riesgo y preferencias personales."/><div className="grid gap-6">        <Card id="participantes" className="xl:col-span-2">
          <CardHeader title="Agentes de inversión" description="El agente define el mandato y las reglas; el modelo es el motor de IA. Cada agente tiene mandato, calendario, riesgo y cartera paper independiente."/>
          <CardBody className="space-y-4">
            {johns.map(a=><Link key={a.id} href={"/agents/technical?agent="+a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent/5 p-4"><div><p className="font-semibold">{a.name}</p><p className="mt-1 text-sm text-muted">Análisis técnico · SPY · {a.frequency==="daily"?"Diario":a.frequency==="hourly"?"Cada hora":"Cada 15 minutos"}</p></div><Badge tone={a.monitoring_enabled&&a.ai_enabled?"pos":"neutral"}>{a.monitoring_enabled&&a.ai_enabled?"Activo · Paper interno":"Pausado"} →</Badge></Link>)}
            {competitors.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><div className="flex items-center gap-3"><span className="h-3 w-3 rounded-full" style={{background:colorFor(p.color_slot)}}/><div><p className="font-semibold">{p.slug==="ai-main"?"Buffy · Análisis fundamental":p.display_name}</p><p className="mt-1 text-sm text-muted">{p.kind==="ai_agent"?(c.agent_profiles.find(a=>a.id===p.id)?.methodology==="hybrid"?"Híbrida · fundamental + técnica":"Fundamental"):"Manual"} · {p.start_date??"Sin fecha"}</p>{c.agent_profiles.find(a=>a.id===p.id&&a.status==="active")&&<details className="mt-2 max-w-xl text-sm text-muted"><summary className="cursor-pointer">Ver mandato y límites</summary><p className="mt-2 whitespace-pre-wrap">{c.agent_profiles.find(a=>a.id===p.id)?.mandate}</p></details>}</div></div><div className="flex items-center gap-2"><Badge tone={p.active?"pos":"neutral"}>{p.active?"Activo":"Inactivo"}</Badge>{p.slug==="ai-main"&&<Link href="/settings" className="text-sm text-accent">Configurar ↗</Link>}</div></div>)}
            {c.agent_profiles.filter(profile=>profile.status==="draft").map(profile=><details key={profile.id} className="rounded-xl border border-border p-4"><summary className="cursor-pointer"><span className="font-semibold">{profile.name}</span><span className="ml-2 text-sm text-muted">· Borrador</span></summary><div className="mt-4"><ActionForm action={saveAgentProfileAction} submit="Guardar cambios"><ProfileFields config={c} profile={profile}/></ActionForm><div className="mt-4 border-t border-border pt-4"><ActionForm action={activateAgentAction} submit="Activar agente paper" confirm="¿Activar esta estrategia con USD 10.000 virtuales en su cuenta paper independiente?"><input type="hidden" name="profile_id" value={profile.id}/>{profile.execution_backend==="internal_paper"?<><input type="hidden" name="account_slot" value="0"/><p className="text-sm text-muted">Paper interno · capital separado, sin cuenta de bróker adicional.</p></>:<><Field label="Cuenta paper dedicada"><Select name="account_slot">{[2,3,4].filter(slot=>!c.agent_profiles.some(p=>p.status==="active"&&p.account_slot===slot)).map(slot=><option key={slot} value={slot}>Cuenta {slot}</option>)}</Select></Field><p className="mt-2 text-sm text-muted">Configurá ALPACA_PAPER_N_KEY_ID y ALPACA_PAPER_N_SECRET_KEY en Vercel (N = número de cuenta). Se verifica identidad y saldo antes de activar.</p></>}</ActionForm></div></div></details>)}
            <details className="rounded-xl border border-border p-4"><summary className="cursor-pointer font-semibold">+ Nueva estrategia</summary><div className="mt-4"><StrategyType hybrid={<ActionForm action={saveAgentProfileAction} submit="Guardar borrador" variant="primary"><input type="hidden" name="methodology" value="hybrid"/><p className="mb-3 text-xs text-muted">Fundamental selecciona activos; técnico optimiza entrada y tamaño. Paper interno, cartera independiente.</p><ProfileFields config={c}/></ActionForm>} fundamental={<ActionForm action={saveAgentProfileAction} submit="Guardar borrador" variant="primary"><ProfileFields config={c}/></ActionForm>} technical={<ActionForm action={createTechnicalAgent} submit="Guardar borrador" variant="primary"><div className="grid gap-3 sm:grid-cols-2"><Field label="Nombre del agente"><Input name="name" required minLength={2} maxLength={60}/></Field><Field label="Perfil de riesgo"><Select name="risk_profile" defaultValue="moderate"><option value="conservative">Conservador</option><option value="moderate">Moderado</option><option value="aggressive">Arriesgado</option></Select></Field><Field label="Frecuencia de análisis"><Select name="frequency" defaultValue="daily"><option value="daily">Diario</option><option value="hourly">Cada hora</option><option value="15min">Cada 15 minutos</option></Select></Field><Field label="Exposición máxima objetivo a SPY (%)"><Input type="number" name="max_exposure" min={1} max={100} defaultValue={100} required/></Field></div><p className="my-3 text-xs text-muted">Universo SPY · máximo una posición · sin cortos ni apalancamiento. Motor y presupuesto en Configuración.</p><MandateField/></ActionForm>}/></div></details>
            <p className="text-sm text-muted">La estrategia activa conserva su cartera e historial. Los borradores no se analizan, no aparecen como rendimiento y no consumen presupuesto de IA. La activación exige una cartera paper independiente y tarifas verificadas. Los mandatos activos son inmutables. Los modelos y presupuestos se administran desde Configuración.</p>
          </CardBody>
        </Card>

</div></>;
}
