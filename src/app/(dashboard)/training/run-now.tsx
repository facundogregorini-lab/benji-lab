"use client";
import {useActionState} from "react";
import {runTrainingNow} from "./actions";

export function RunTrainingNow({enabled}:{enabled:boolean}){
 const [state,action,pending]=useActionState(runTrainingNow,{message:"",ok:false});
 return <form action={action} className="mt-3 space-y-2">
  <button type="submit" disabled={!enabled||pending} className="rounded-lg bg-foreground text-background px-4 py-2 text-sm font-medium border border-border disabled:cursor-not-allowed disabled:opacity-50">{pending?"Ejecutando backtests…":"Ejecutar ahora"}</button>
  <p className="text-xs text-muted">Ed, John Diario y John Intradiario · sin órdenes ni gasto de IA. Si hay operaciones activas, no se inicia.</p>
  <p role="status" aria-live="polite" className={state.ok?"text-sm":"text-sm text-warn"}>{pending?"Validando datos y ejecutando los protocolos disponibles.":state.message}</p>
 </form>;
}
