import type {Frequency} from "./indicators";

export const PAPER_FEE=.001;
export const DIRECTIONAL_VERSION="john-v2.0-long-short";
export function directionalEnabled(id:string){return id==="john"||id==="aurora";}
export function exposureCap(id:string,frequency:Frequency,configured:number){
 if(!Number.isFinite(configured)||configured<0||configured>1)throw Error("Invalid exposure");
 return directionalEnabled(id)?Math.min(configured,frequency==="daily"?.2:.1):configured;
}
export function signedTarget(id:string,frequency:Frequency,configured:number,action:string):number|null{
 const cap=exposureCap(id,frequency,configured);
 return action==="buy"?cap:action==="sell"?(directionalEnabled(id)?-cap:0):action==="flat"&&directionalEnabled(id)?0:null;
}
export function roundShares(n:number){return Math.trunc(n*1e8)/1e8;}
export type PaperFill={side:"buy"|"sell";shares:number;price:number;fee:number};
export function signedRebalance(cash:number,qty:number,target:number,price:number):{cash:number;qty:number;fill:PaperFill|null}{
 if(![cash,qty,target,price].every(Number.isFinite)||cash<0||price<=0||Math.abs(target)>1)throw Error("Invalid signed paper inputs");
 const nav=cash+qty*price;if(nav<=0)throw Error("Nonpositive paper equity");
 const side=Math.sign(target*nav/price-qty);
 const desired=roundShares(target*(nav+PAPER_FEE*side*qty*price)/(price*(1+target*PAPER_FEE*side)));
 const delta=desired-qty;
 if(Math.abs(delta)<1e-8)return {cash,qty,fill:null};
 const fee=Math.abs(delta)*price*PAPER_FEE;
 const nextCash=cash-delta*price-fee;
 if(nextCash< -1e-7||nextCash+desired*price<=0)throw Error("Paper collateral insufficient");
 return {cash:Math.max(0,nextCash),qty:desired,fill:{side:delta>0?"buy":"sell",shares:Math.abs(delta),price,fee}};
}
/** Signed average-cost basis, allocating each fill's fee between closed and newly opened shares. */
export function signedFillAccounting(qty:number,basis:number,f:PaperFill){
 const delta=f.side==="buy"?f.shares:-f.shares;
 const sign=Math.sign(qty),dSign=Math.sign(delta),feePerShare=f.fee/f.shares;
 const close=sign!==0&&sign!==dSign?Math.min(Math.abs(qty),f.shares):0;
 const open=f.shares-close,avg=qty!==0?basis/qty:0;
 const realized=close*(sign*(f.price-avg)-feePerShare);
 const nextQty=qty+delta;
 const nextBasis=(qty+close*dSign)*avg+open*dSign*(f.price+dSign*feePerShare);
 const label=close&&open?(dSign===1?"Cerrar corto y abrir largo":"Cerrar largo y abrir corto"):close?(dSign===1?"Cerrar corto":"Cerrar largo"):(dSign===1?"Abrir/ampliar largo":"Abrir/ampliar corto");
 return {qty:Math.abs(nextQty)<1e-8?0:nextQty,basis:Math.abs(nextQty)<1e-8?0:nextBasis,realized,label};
}
