import "server-only";
import {createHash,createHmac} from "node:crypto";
export const BUCKET="benji-research-archive";
const sha=(v:Buffer|string)=>createHash("sha256").update(v).digest("hex");
const hmac=(k:Buffer|string,v:string)=>createHmac("sha256",k).update(v).digest();
function config(){
 const endpoint=process.env.RESEARCH_AWS_ENDPOINT_URL_S3,region=process.env.RESEARCH_AWS_REGION,access=process.env.RESEARCH_AWS_ACCESS_KEY_ID,secret=process.env.RESEARCH_AWS_SECRET_ACCESS_KEY;
 if(!endpoint||!region||!access||!secret)throw Error("Research object storage credentials missing");
 const u=new URL(endpoint);
 if(u.protocol!=="https:"||!/^br-cool-bar-am13en6k\.storage\.[a-z0-9.-]+\.aws\.neon\.tech$/.test(u.hostname)||u.pathname!=="/"||u.search||u.hash||u.username||u.password||u.port||!/^[a-z0-9-]{3,30}$/.test(region))throw Error("Unexpected research storage endpoint");
 return {u,region,access,secret};
}
async function request(method:"GET"|"PUT",key:string,body:Buffer=Buffer.alloc(0)){
 if(!/^spy\/daily\/[a-f0-9]{64}\.json\.gz$/.test(key)||body.length>1000000)throw Error("Invalid archive key/size");
 const c=config(),url=new URL("/"+BUCKET+"/"+key,c.u),stamp=new Date().toISOString().replace(/[:-]|\.\d{3}/g,""),day=stamp.slice(0,8),hash=sha(body);
 const signed="host;x-amz-content-sha256;x-amz-date",headers="host:"+url.host+"\nx-amz-content-sha256:"+hash+"\nx-amz-date:"+stamp+"\n";
 const canonical=[method,url.pathname,"",headers,signed,hash].join("\n"),scope=day+"/"+c.region+"/s3/aws4_request";
 const signing=hmac(hmac(hmac(hmac("AWS4"+c.secret,day),c.region),"s3"),"aws4_request");
 const signature=hmac(signing,["AWS4-HMAC-SHA256",stamp,scope,sha(canonical)].join("\n")).toString("hex");
 return fetch(url,{method,headers:{"x-amz-content-sha256":hash,"x-amz-date":stamp,Authorization:"AWS4-HMAC-SHA256 Credential="+c.access+"/"+scope+", SignedHeaders="+signed+", Signature="+signature,...(method==="PUT"?{"Content-Type":"application/gzip"}:{})},body:method==="PUT"?new Uint8Array(body):undefined,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
}
export async function getPrivateArchive(key:string){
 const r=await request("GET",key);
 if(r.status===404)return null;
 if(!r.ok)throw Error("Research storage read failed: "+r.status);
 const n=Number(r.headers.get("content-length")??0);
 if(n>1000000)throw Error("Archive too large");
 const body=Buffer.from(await r.arrayBuffer());if(body.length>1000000)throw Error("Archive too large");
 return body;
}
export async function putVerifiedArchive(key:string,body:Buffer){
 const prior=await getPrivateArchive(key);
 if(prior){if(sha(prior)!==sha(body))throw Error("Immutable archive mismatch");return sha(prior);}
 const r=await request("PUT",key,body);if(!r.ok)throw Error("Research storage write failed: "+r.status);
 const read=await getPrivateArchive(key);if(!read||sha(read)!==sha(body))throw Error("Archive read-back mismatch");return sha(read);
}
