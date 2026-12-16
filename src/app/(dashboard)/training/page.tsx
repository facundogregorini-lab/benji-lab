import {requireBetaOwner} from "@/lib/auth/beta";
import {johnLabState} from "@/lib/research/john-intraday-lab";
import {JohnLabPanel} from "./john-lab-panel";
import {PageHeader} from "@/components/ui";
export const dynamic="force-dynamic";
export const maxDuration=300;
export default async function TrainingPage(){
 await requireBetaOwner();
 const john=await johnLabState().catch(e=>{console.error("training:john-state",e instanceof Error?e.name:"unknown");return null});
 return <div className="space-y-4"><PageHeader title="Training Lab" description="Investigación y backtests aislados · sin órdenes ni promoción de estrategias."/>
 <a href="/training/history" className="block text-sm text-accent">Informes históricos y configuración anterior ↗</a>
 {john?.settings?<JohnLabPanel settings={john.settings} runs={john.runs}/>:<section className="rounded-lg border border-border p-4"><h2 className="font-semibold">John Intradiario</h2><p className="text-sm text-muted">No se pudo consultar la base de investigación. No se perdieron los experimentos. Recargá la página.</p></section>}
 </div>;
}
