import {packToolEvidence} from "./columnar-evidence";
/** A narrowly scoped rollout. Already-started workflows keep their persisted wire version. */
const approvedIds=new Set(["a8c68529-4a50-4458-a1f8-058f3d3dd826","88c3d0a4-427e-40d7-8852-9a65e8bd2557"]);
export function leanWireEnabled(participantId:string,existing:Record<string,unknown>|undefined,live:boolean):boolean{
 return existing!==undefined?existing.lean_wire_v1===true:live&&approvedIds.has(participantId);
}
export const COLUMNAR_INSTRUCTION="Las tablas encoding=columnar-v1 contienen nombres de columnas (columns) y filas (rows) en el mismo orden. Interpretá cada fila como un registro completo, preservando los valores, fechas, unidades, nulos y fuentes; no es una agregación.";
/** Avoid embedding serialized snapshot JSON in another JSON string. Exact data, same scope. */
export function researchSnapshotWire(input:string,enabled:boolean):unknown{
 if(!enabled)return input;
 const match=/^(Datos disponibles \(JSON\)\. Fecha de corte: \d{4}-\d{2}-\d{2}\.)\n([\s\S]+)$/.exec(input);
 if(!match)return input;
 try{const data=JSON.parse(match[2]);if(!data||typeof data!=="object"||Array.isArray(data))return input;return {description:match[1],data};}catch{return input;}
}
/** Keep the old inclusion set and size limit. Compression never adds or removes evidence. */
export function selectResearchEvidence(raw:string,name:string,used:number,cap:number,enabled:boolean){
 const included=used+raw.length<=cap;
 const wire=included&&enabled?packToolEvidence(name,raw):raw;
 return {included,wire,used:included?used+raw.length:used};
}
