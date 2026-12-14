import "server-only";
import { createHash } from "node:crypto";
import { hasVerifiedDecisorPricing } from "./model-policy";
import { env } from "@/lib/env";
import { getAccount,getPositions,listOrders } from "@/lib/integrations/alpaca/trading";
import { hasPaperAccount,withPaperAccount } from "@/lib/integrations/alpaca/client";
import type { Participant } from "@/lib/data/repo";
import type { ExperimentConfig } from "./config";
import { profileFor,accountSlotFor } from "./agent-routing";
export const accountFingerprint=(id:string)=>createHash("sha256").update("benji-paper:"+id).digest("hex");
export async function verifyDedicatedAccount(slot:number,capital:number,c:ExperimentConfig){
 if(slot<2||slot>4||!Number.isInteger(slot)||!hasPaperAccount(slot))throw Error("Configurá las dos claves paper de la cuenta seleccionada en Vercel");
 const main=await withPaperAccount(1,getAccount);
 const account=await withPaperAccount(slot,getAccount);
 const hash=accountFingerprint(account.id);
 const primary_account_fingerprint=accountFingerprint(main.id);
 if(c.primary_account_fingerprint&&c.primary_account_fingerprint!==primary_account_fingerprint)throw Error("La identidad de la cuenta principal cambió");
 if(account.id===main.id||c.agent_profiles.some(p=>p.status==="active"&&(p.account_slot===slot||p.account_fingerprint===hash)))throw Error("La cuenta paper ya está asignada a otro agente");
 const [positions,orders]=await withPaperAccount(slot,()=>Promise.all([getPositions(),listOrders({status:"open"})]));
 if(account.status!=="ACTIVE"||account.account_blocked||account.trading_blocked||account.currency!=="USD"||!Number.isFinite(Number(account.cash))||Number(account.cash)<capital||positions.length||orders.length)throw Error("La cuenta paper debe estar activa, vacía y con capital suficiente");
 return {account_fingerprint:hash,primary_account_fingerprint};
}
export async function withParticipantAccount<T>(p:Participant,c:ExperimentConfig,fn:()=>Promise<T>):Promise<T>{
 const slot=accountSlotFor(p,c);
 const profile=profileFor(p,c);
 if(!hasPaperAccount(slot))throw Error("Faltan credenciales paper");
 const main=await withPaperAccount(1,getAccount);
 const mainHash=accountFingerprint(main.id);
 if(c.primary_account_fingerprint&&c.primary_account_fingerprint!==mainHash)throw Error("La identidad de la cuenta principal cambió");
 if(c.agent_profiles.some(a=>a.status==="active"&&a.account_fingerprint===mainHash))throw Error("La cuenta principal está asignada a otro agente");
 if(profile){
  const a=await withPaperAccount(slot,getAccount);
  if(a.id===main.id||accountFingerprint(a.id)!==profile.account_fingerprint||a.status!=="ACTIVE"||a.account_blocked||a.trading_blocked)throw Error("Identidad de cuenta paper distinta o no operativa");
 }
 return withPaperAccount(slot,fn);
}
export function checkModel(model:string){if(!hasVerifiedDecisorPricing(model,env().OPENAI_MODEL))throw Error("Modelo sin tarifas verificadas");}
