import {requireBetaOwner} from "@/lib/auth/beta";
import {adminEmails} from "@/lib/env";
import {sql} from "@/lib/db";
import {saveInvitation} from "./actions";
import {UserPlus,ShieldCheck} from "lucide-react";
type Invitation={email:string;status:string;allowed_model:string;monthly_limit_usd:string;max_run_usd:string;max_runs_per_day:number;last_login_at:string|null};
const field="w-full min-h-10 rounded-lg border border-border-strong bg-panel-2 px-3 text-sm text-fg";
const button="min-h-10 rounded-lg bg-accent px-4 text-sm font-semibold text-bg hover:opacity-90";
function PolicyForm({row}:{row?:Invitation}){
 return <form action={saveInvitation} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
 <label className="text-xs text-muted">Correo<input name="email" type="email" required maxLength={254} defaultValue={row?.email} readOnly={!!row} className={field}/></label>
 <label className="text-xs text-muted">Estado<select name="status" defaultValue={row?.status??"approved"} className={field}><option value="approved">Autorizado</option><option value="pending">Pendiente</option><option value="revoked">Revocado</option></select></label>
 <label className="text-xs text-muted">Modelo permitido (futura ejecución)<select name="model" defaultValue={row?.allowed_model??"none"} className={field}><option value="none">Sólo lectura</option><option value="gpt-6.2-sol">GPT-6.2 Sol</option><option value="gpt-6.3-astra">GPT-6.3 Astra</option><option value="gpt-6.2-astra">GPT-6.2 Astra (anterior)</option></select></label>
 <label className="text-xs text-muted">Tope mensual (USD)<input name="monthly" type="number" min="0" max="100" step=".01" defaultValue={row?.monthly_limit_usd??0} required className={field}/></label>
 <label className="text-xs text-muted">Tope por análisis (USD)<input name="run" type="number" min="0" max="5" step=".01" defaultValue={row?.max_run_usd??0} required className={field}/></label>
 <label className="text-xs text-muted">Análisis por día<input name="daily" type="number" min="0" max="5" step="1" defaultValue={row?.max_runs_per_day??0} required className={field}/></label>
 <div className="sm:col-span-2 lg:col-span-3"><button className={button}>{row?"Guardar permisos":"Autorizar correo"}</button></div>
 </form>;
}
export default async function Invitations({searchParams}:{searchParams:Promise<{saved?:string;error?:string}>}){
 await requireBetaOwner();
 const sp=await searchParams;
 const rows=await sql()<Invitation[]>`select email,status,allowed_model,monthly_limit_usd,max_run_usd,max_runs_per_day,last_login_at from public.app_beta_access order by case status when 'pending' then 0 when 'approved' then 1 else 2 end,created_at desc`;
 const admins=await sql()< {email:string}[]>`select email from public.app_admins order by email`;
 const authorized=admins.filter(a=>adminEmails().includes(a.email.toLowerCase()));
 return <div className="mx-auto max-w-6xl space-y-6"><header><p className="text-xs font-semibold uppercase tracking-widest text-accent">Benji Beta · Administración</p><h1 className="mt-2 text-3xl font-semibold">Invitaciones</h1><p className="mt-2 text-sm text-muted">Autorizá correos y administrá solicitudes y políticas de uso.</p></header>
 <div className="grid grid-cols-3 gap-3">{[[authorized.length+rows.filter(r=>r.status==="approved").length,"Autorizados"],[rows.filter(r=>r.status==="pending").length,"Pendientes"],[0,"USD · IA invitados"]].map(([v,label])=><div key={label} className="rounded-xl border border-border bg-panel p-4"><p className="text-2xl font-semibold tabular">{v}</p><p className="text-xs text-muted">{label}</p></div>)}</div>
 <p className="flex items-start gap-2 rounded-xl border border-border bg-panel p-4 text-sm text-muted"><ShieldCheck size={19} className="shrink-0 text-pos"/>Los invitados sólo pueden consultar resultados. Las políticas de modelo y presupuesto se guardan para la futura ejecución aislada por usuario; no habilitan llamadas de IA ni acceso al broker.</p>
 {sp.saved&&<p role="status" className="text-sm text-pos">Permisos guardados.</p>}{sp.error&&<p role="alert" className="text-sm text-neg">Revisá los valores: sólo lectura exige topes cero, y el tope por análisis no puede superar el mensual.</p>}
 <section className="rounded-2xl border border-border bg-panel p-5"><h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><UserPlus size={20} className="text-accent"/>Invitar a la beta</h2><PolicyForm/><p className="mt-3 text-xs text-muted">Compartí https://benji-lab.vercel.app/login?access=1. El invitado solicita su código de acceso; no se envía correo automáticamente al autorizar.</p></section>
 <section className="space-y-3"><h2 className="text-lg font-semibold">Usuarios y solicitudes</h2>{authorized.map(a=><div key={a.email} className="rounded-xl border border-border bg-panel p-4"><p className="break-all font-medium">{a.email}</p><p className="text-xs text-accent">Administrador · acceso existente</p></div>)}{rows.map(r=><details key={r.email} className="rounded-xl border border-border bg-panel p-4"><summary className="cursor-pointer"><span className="break-all font-medium">{r.email}</span><span className="ml-2 text-xs text-muted">{r.status==="approved"?"Autorizado":r.status==="pending"?"Pendiente":"Revocado"} · USD {r.monthly_limit_usd}/mes</span></summary><div className="mt-4"><PolicyForm row={r}/><p className="mt-3 text-xs text-muted">Último acceso: {r.last_login_at?new Date(r.last_login_at).toLocaleString("es-AR"):"Nunca"}</p></div></details>)}{!rows.length&&<p className="text-sm text-muted">Todavía no hay invitados.</p>}</section></div>
}
