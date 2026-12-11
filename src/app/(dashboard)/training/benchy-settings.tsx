import {Card,CardHeader,CardBody} from "@/components/ui";
import {getBenchySettings,formatBenchyTime} from "@/lib/experiment/benchy-schedule";
import {setBenchySettings} from "./actions";
export async function BenchySettingsCard(){
 const s=await getBenchySettings();
 return <Card><CardHeader title="Benji · configuración de cada set de testeo" description="Programación local, presupuesto máximo por ciclo y revisión independiente. No activa simulación histórica con LLM."/><CardBody>
 <form action={setBenchySettings} className="space-y-4">
 <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={s.benchy_enabled}/> Ejecución automática de Benji</label>
 <div className="grid gap-3 sm:grid-cols-3"><label className="space-y-1 text-sm"><span className="text-muted">Frecuencia</span><select name="frequency" defaultValue={s.benchy_frequency} className="w-full rounded-lg border border-border bg-panel-2 p-2"><option value="daily">Todos los días</option><option value="weekdays">Lunes a viernes</option><option value="weekly">Semanal</option><option value="monthly">Mensual</option></select></label>
 <label className="space-y-1 text-sm"><span className="text-muted">Hora · Argentina (UTC−3)</span><input type="time" step="900" name="time" required defaultValue={formatBenchyTime(s)} className="w-full rounded-lg border border-border bg-panel-2 p-2"/></label>
 <label className="space-y-1 text-sm"><span className="text-muted">Máximo IA por set (USD)</span><input type="number" name="budget" min="0" max="10" step="0.01" required defaultValue={s.benchy_set_budget_usd.toFixed(2)} className="w-full rounded-lg border border-border bg-panel-2 p-2"/></label>
 <label className="space-y-1 text-sm"><span className="text-muted">Día de semana (si semanal)</span><select name="weekday" defaultValue={s.benchy_weekday} className="w-full rounded-lg border border-border bg-panel-2 p-2">{["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"].map((x,i)=><option key={i} value={i}>{x}</option>)}</select></label>
 <label className="space-y-1 text-sm"><span className="text-muted">Día del mes (si mensual)</span><input type="number" min="1" max="28" name="monthday" required defaultValue={s.benchy_monthday} className="w-full rounded-lg border border-border bg-panel-2 p-2"/></label></div>
 <div className="flex items-center gap-3 flex-wrap"><button className="rounded-lg bg-foreground text-background px-4 py-2 text-sm font-medium">Guardar configuración</button><span className="text-xs text-muted">Tope mensual Training Lab: USD {s.monthly_ai_budget_usd.toFixed(2)} · USD 0 = sólo cálculos objetivos.</span></div>
 <p className="text-xs text-muted">Se verifica costo antes de la llamada, se reserva el máximo calculado y no se reintenta automáticamente. El presupuesto global y mensual pueden reducir el disponible. La auditoría revisa la última evidencia; todavía no ejecuta nuevas variantes por sí sola. Prioridad operativa: si coincide con un análisis productivo, se conservan controles objetivos sin llamada IA.</p>
 </form></CardBody></Card>;
}
