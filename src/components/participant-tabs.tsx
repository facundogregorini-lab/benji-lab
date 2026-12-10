import Link from "next/link";
import {cn} from "@/components/ui";
import {colorFor} from "@/lib/dashboard/competition";
import type {Participant} from "@/lib/data/repo";

export function ParticipantTabs({parts,current,base,technical=[]}:{parts:Participant[];current:string;base:string;technical:{strategy:string;name:string;color:string}[]} | {parts:Participant[];current:string;base:string;technical?:undefined}){
 const entries=[...parts.map(p=>({id:p.id,key:p.slug,name:p.display_name,color:p.kind==="passive_benchmark"?null:colorFor(p.color_slot)})),...technical.map(t=>({id:"tech-"+t.strategy,key:"tech-"+t.strategy,name:t.name,color:t.color}))];
 return <nav aria-label="Elegir agente" className="mb-4 flex flex-wrap gap-2">{entries.map(p=><Link key={p.id} href={base+"?p="+encodeURIComponent(p.key)} aria-current={p.key===current?"page":undefined} className={cn("flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium sm:text-sm",p.key===current?"border-border-strong bg-panel-2 text-fg":"border-border text-muted hover:text-fg")}>{p.color&&<span className="h-2 w-2 shrink-0 rounded-full" style={{background:p.color}}/>}{p.name}</Link>)}</nav>;
}
