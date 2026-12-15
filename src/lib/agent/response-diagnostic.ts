/** Only accept provider-reported actual usage, never synthesize zero from absent metrics. */
export function hasReportedUsage(value:unknown):boolean{
 if(!value||typeof value!=="object")return false;
 const u=value as {input_tokens?:unknown;output_tokens?:unknown};
 return [u.input_tokens,u.output_tokens].every(n=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0);
}
const safe=(value:unknown)=>typeof value==="string"&&/^[a-zA-Z0-9_.-]{1,100}$/.test(value)?value:null;
type ResponseMeta={status?:unknown;error?:{code?:unknown}|null;incomplete_details?:{reason?:unknown}|null;usage?:unknown};
export function responseDiagnostic(stage:"research"|"decision"|"reconciliation",r:ResponseMeta):string|null{
 const usage=hasReportedUsage(r.usage);
 if(r.status==="completed")return usage?null:stage+"_usage_unverified";
 const status=safe(r.status)??"unknown";
 const detail=safe(r.error?.code)??safe(r.incomplete_details?.reason)??"no_code";
 return stage+"_provider_"+status+":"+detail+(usage?"":":usage_unverified");
}
