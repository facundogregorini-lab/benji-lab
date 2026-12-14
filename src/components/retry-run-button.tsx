"use client";

import {useActionState} from "react";
import {RotateCw} from "lucide-react";
import {retryAgentAction} from "@/app/(dashboard)/dashboard/retry-actions";

export function RetryRunButton({id,kind}:{id:string;kind:"fundamental"|"technical"}){
 const [state,action,pending]=useActionState(retryAgentAction,{ok:false,message:""});
 return <form action={action} onSubmit={e=>{if(!window.confirm("¿Reintentar este análisis paper? Puede consumir presupuesto de IA adicional."))e.preventDefault();}} className="flex flex-col items-start gap-1 sm:items-end">
  <input type="hidden" name="run_id" value={id}/><input type="hidden" name="kind" value={kind}/>
  <button type="submit" disabled={pending||state.ok} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-strong px-3 text-xs font-medium hover:border-accent disabled:opacity-50"><RotateCw size={13} className={pending?"animate-spin":""}/>{pending?"Encolando…":state.ok?"En cola":"Reintentar"}</button>
  {state.message&&<p role="status" className={"max-w-xs text-xs "+(state.ok?"text-pos":"text-neg")}>{state.message}</p>}
 </form>;
}
