export type HealthJob = {job:string;status:string;started_at:string;finished_at:string|null;run_key:string};
export type HealthAlert = {severity:"warning"|"critical";code:string;message:string};
export function operationalAlerts(input:{nowMs:number;date:string;startDate:string|null;active:boolean;paused:boolean;spent:number;budget:number;errors:number;jobs:HealthJob[];isTradingDay:boolean;utcMinute:number;reconciliation:string|null;unresolved:number}):HealthAlert[]{
 const alerts:HealthAlert[]=[];
 const push=(severity:HealthAlert["severity"],code:string,message:string)=>alerts.push({severity,code,message});
 if(input.budget<=0||input.spent>=input.budget)push("critical","budget","Presupuesto mensual de IA agotado.");
 else if(input.spent>=input.budget*.8)push("warning","budget","Consumo de IA superior al 80% del presupuesto mensual.");
 if(input.errors>0)push("warning","errors",`${input.errors} errores registrados en las últimas 24 horas.`);
 if(input.reconciliation==="mismatch")push("critical","reconciliation","Diferencia entre las posiciones internas y Alpaca. Revisar conciliación.");
 if(input.unresolved>0)push("warning","orders",`${input.unresolved} órdenes pendientes de confirmación del broker.`);
 if(!input.active||!input.startDate||input.date<input.startDate)return alerts;
 if(input.paused)push("warning","paused","Envío de órdenes pausado.");
 if(!input.isTradingDay)return alerts;
 // UTC schedule, plus 25 minutes of tolerance. Do not alert before a job is due.
 for(const [job,due,label] of [["prepare",685,"Actualización de datos"],["analyze",745,"Análisis de inversión"],["close",1345,"Cierre y conciliación"]] as const){
  if(input.utcMinute<due)continue;
  const run=input.jobs.find(j=>j.job===job&&j.run_key===input.date);
  if(!run)push("warning",job,label+": sin ejecución registrada.");
  else if(run.status==="failed")push("critical",job,label+": ejecución fallida.");
  else if(run.status==="running"&&input.nowMs-Date.parse(run.started_at)>15*60_000)push("critical",job,label+": ejecución sin finalizar.");
  else if(run.status==="skipped")push("warning",job,label+": ejecución omitida. Revisar actividad.");
 }
 return alerts;
}
