import { betaOwner } from "@/lib/auth/beta";
import { requireAdmin } from "@/lib/auth/server";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment } from "@/lib/data/repo";
import { Nav } from "@/components/layout/nav";
import { signOut } from "@/app/login/actions";
import { ChartNoAxesCombined, LogOut } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
export const metadata:Metadata={robots:{index:false,follow:false}};

export default async function DashboardLayout({children}:{children:React.ReactNode}){
 const viewer=await requireAdmin();
 const exp=flags.hasDatabase()?await getCurrentExperiment().catch(()=>null):null;
 const cfg=exp?(await getConfig(exp.id)).config:null;
 const showInvitations=!viewer.devBypass&&await betaOwner(viewer.email);
 const killed=flags.hardKillSwitch()||cfg?.kill_switch;
 return <div className="mx-auto min-h-dvh max-w-[1600px] md:flex">
 <aside className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-border bg-bg/95 px-4 py-3 backdrop-blur-xl md:h-dvh md:w-64 md:shrink-0 md:flex-col md:items-stretch md:justify-start md:border-b-0 md:border-r md:p-5">
 <Link href="/dashboard" className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent"><ChartNoAxesCombined size={24}/></span><span><span className="block text-lg font-bold tracking-tight">Benji</span></span></Link>
 <div className="flex items-center gap-2 md:hidden"><span className="rounded-full border border-pos/25 bg-pos/10 px-3 py-1.5 text-xs font-medium text-pos">Paper</span>{!viewer.devBypass&&<form action={signOut}><button aria-label="Cerrar sesión" className="grid h-11 w-11 place-items-center rounded-xl text-muted"><LogOut size={19}/></button></form>}</div>
 <Nav showInvitations={showInvitations} mode="desktop"/>
 <div className="mt-auto hidden rounded-2xl border border-border bg-panel p-4 md:block">
 <div className="flex items-center gap-2 text-sm"><span className={`h-2 w-2 rounded-full ${killed?"bg-warn":"bg-pos"}`}/>{killed?"Operaciones pausadas":"Paper trading"}</div><p className="mt-2 text-xs text-muted">Cuenta de inversión simulada.</p><p className="mt-4 truncate text-xs text-muted">{viewer.email}</p>{!viewer.devBypass&&<form action={signOut}><button className="mt-2 flex min-h-10 items-center gap-2 text-sm text-muted hover:text-fg"><LogOut size={16}/>Cerrar sesión</button></form>}
 </div></aside>
 <main className="min-w-0 flex-1 px-4 pb-28 pt-6 sm:px-6 md:px-8 md:pb-10 lg:px-10">
 {exp?.is_mock&&<p className="mb-5 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-warn">Datos MOCK. No son resultados reales.</p>}{killed&&<p className="mb-4 rounded-xl border border-warn/30 bg-warn/10 p-3 text-sm text-warn">Operaciones pausadas por el control de seguridad.</p>}{children}
 </main><Nav showInvitations={showInvitations} mode="mobile"/></div>;
}
