import LegacyTrainingPage from "../legacy-page";
export const dynamic="force-dynamic";
export const maxDuration=300;
export default function Page(){return <div className="space-y-4"><a className="text-sm text-accent" href="/training">Volver al laboratorio</a><LegacyTrainingPage/></div>}
