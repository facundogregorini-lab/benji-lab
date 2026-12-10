"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LayoutDashboard, Wallet, Brain, ArrowLeftRight, BookOpen, ClipboardList, Settings, Menu, X, UserPlus, ShieldCheck, FlaskConical } from "lucide-react";
import { cn } from "@/components/ui";
const LINKS = [
 {href:"/dashboard",label:"Resumen",icon:LayoutDashboard},
 {href:"/portfolio",label:"Cartera",icon:Wallet},
 {href:"/intelligence",label:"Análisis",icon:Brain},
 {href:"/transactions",label:"Órdenes",icon:ArrowLeftRight},
 {href:"/journal",label:"Historial",icon:BookOpen},
 {href:"/experiment",label:"Metodología",icon:ClipboardList},
 {href:"/agents",label:"Agentes de inversión",icon:Brain},
 {href:"/settings",label:"Configuración",icon:Settings},
];
export function Nav({showInvitations=false,mode="desktop"}:{showInvitations?:boolean;mode?:"desktop"|"mobile"}){
 const links=showInvitations?[...LINKS,{href:"/benchy",label:"Benji",icon:ShieldCheck},{href:"/ed",label:"Ed Lab",icon:FlaskConical},{href:"/training",label:"Training Lab",icon:BookOpen},{href:"/invitations",label:"Invitaciones",icon:UserPlus}]:LINKS;
 const primary=links.filter(l=>["/dashboard","/portfolio","/intelligence","/transactions","/agents"].includes(l.href));
 const secondary=links.filter(l=>!primary.some(p=>p.href===l.href));
 const path=usePathname();
 const [more,setMore]=useState(false);
 const active=(href:string)=>href==="/dashboard"?path==="/dashboard":path.startsWith(href);
 return <>
 {mode==="desktop"&&<nav className="hidden space-y-1 md:block" aria-label="Secciones">
 {links.map(({href,label,icon:Icon})=><Link key={href} href={href} aria-current={active(href)?"page":undefined} className={cn("flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors",active(href)?"bg-accent/15 text-accent":"text-muted hover:bg-panel-2 hover:text-fg")}><Icon size={20}/>{label}</Link>)}
 </nav>}
 {mode==="mobile"&&<div className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
 {more&&<nav aria-label="Más secciones" className="grid max-h-[50dvh] grid-cols-2 gap-2 overflow-y-auto border-b border-border p-3">{secondary.map(({href,label,icon:Icon})=><Link onClick={()=>setMore(false)} key={href} href={href} className={cn("flex min-h-12 items-center gap-2 rounded-xl p-3 text-sm",active(href)?"bg-accent/15 text-accent":"bg-panel-2 text-fg")}><Icon size={20}/>{label}</Link>)}</nav>}
 <nav aria-label="Navegación móvil" className="grid grid-cols-6 gap-0.5 px-1 py-2">
 {primary.map(({href,label,icon:Icon})=><Link onClick={()=>setMore(false)} key={href} href={href} aria-current={active(href)?"page":undefined} className={cn("flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium",active(href)?"bg-accent/15 text-accent":"text-muted")}><Icon size={22}/>{href==="/agents"?"Agentes":label}</Link>)}
 <button aria-expanded={more} onClick={()=>setMore(!more)} className={cn("flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium",more||secondary.some(l=>active(l.href))?"bg-accent/15 text-accent":"text-muted")}>{more?<X size={23}/>:<Menu size={23}/>}Más</button>
 </nav></div>}</>;
}
