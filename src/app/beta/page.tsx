import Link from "next/link";
import {requireBetaGuest} from "@/lib/auth/beta";
import {publicHistory} from "@/lib/dashboard/public-history";
import {PublicPerformance} from "@/components/charts/public-performance";
import {signOut} from "@/app/login/actions";
import {ShieldCheck,ChartNoAxesCombined} from "lucide-react";
export default async function BetaPage(){
 const viewer=await requireBetaGuest();
 const data=await publicHistory().catch(()=>({points:[],startDate:null}));
 return <main className="mx-auto min-h-dvh max-w-4xl space-y-6 px-5 py-10"><header className="flex flex-wrap items-center justify-between gap-3"><Link href="/" className="flex items-center gap-2 text-xl font-semibold"><ChartNoAxesCombined className="text-accent"/>Benji Beta</Link><form action={signOut}><button className="text-sm text-muted">Cerrar sesión</button></form></header><div><h1 className="text-3xl font-semibold">Bienvenido a Benji</h1><p className="mt-2 break-all text-sm text-muted">{viewer.email}</p></div><div className="flex items-start gap-3 rounded-xl border border-border bg-panel p-4 text-sm"><ShieldCheck className="shrink-0 text-pos"/><div><p className="font-medium">Acceso autorizado · Beta privada</p><p className="mt-1 text-muted">Explorá el rendimiento y creá tus agentes en borrador. La ejecución personalizada todavía no está habilitada.</p></div></div><Link href="/beta/agents" className="inline-flex rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-bg">Agentes de inversión</Link><PublicPerformance points={data.points} startDate={data.startDate}/><p className="text-xs text-muted">Paper trading con datos de mercado reales. No es asesoramiento de inversión.</p></main>;
}
