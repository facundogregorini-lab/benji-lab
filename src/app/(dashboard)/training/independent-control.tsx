"use client";
import {useActionState} from "react";
import {independentAction} from "./independent-actions";
export function IndependentControl({generation}:{generation:number}){
 const [state,action,pending]=useActionState(independentAction,{message:"",ok:false});
 return <form action={action} className="space-y-2"><input type="hidden" name="generation" value={generation}/><label className="flex gap-2 items-center text-sm"><input type="checkbox" name="confirm" value="yes" required/> Congelar la hipótesis y consumir una sola vez las 30 sesiones reservadas.</label><button disabled={pending} className="rounded-lg border border-border p-2 text-sm">{pending?"Evaluando…":"Ejecutar holdout independiente"}</button><p role="status" className="text-xs text-muted">{state.message}</p></form>
}
