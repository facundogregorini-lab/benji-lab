/** Challenger-only: replace an identical, previously visible read-only result by a reference.
 * The full original output remains in the run audit. No summarization, no cross-run or agent cache.
 */
export type EvidenceRecord={name:string;args:string;output:string;ref:string};
export class EvidenceIndex {
 private readonly index=new Map<string,string>();
 constructor(records:readonly EvidenceRecord[]=[]){for(const r of records)this.remember(r);}
 private key(r:EvidenceRecord):string|null {
  try {
   const out=JSON.parse(r.output);
   if(out==null||typeof out!=="object"||(!Array.isArray(out)&&("error" in out||out.available===false)))return null;
   return JSON.stringify([r.name,r.args,r.output]);
  }catch{return null;}
 }
 private remember(r:EvidenceRecord){const key=this.key(r);if(key!==null&&!this.index.has(key))this.index.set(key,r.ref);}
 observe(r:EvidenceRecord):{output:string;evidenceRef?:string}{
  const key=this.key(r), prior=key===null?undefined:this.index.get(key);
  if(prior){const output=JSON.stringify({identical_evidence_ref:prior,note:"Resultado idéntico al ya visible en este contexto; usá el dato original íntegro."});if(output.length<r.output.length)return {output,evidenceRef:prior};}
  this.remember(r);return {output:r.output};
 }
}
