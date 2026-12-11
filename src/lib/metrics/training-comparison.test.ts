import {describe,it,expect} from "vitest";
import {compareSamples,matchedWindow,pairedReturns} from "./training-comparison";
describe("training comparisons",()=>{
 it("reports significant gains and losses, not simply the sign",()=>{
 const up=Array.from({length:252},(_,i)=>.002+(i%2?.0002:-.0002));
 const out=compareSamples([{values:up,delta:20},{values:up.map(x=>-x),delta:-20},{values:up.slice(0,20),delta:2},{values:up.map((_,i)=>i%2?.001:-.001),delta:0}]);
 expect(out.map(x=>x.verdict)).toEqual(["Ganó","Perdió","Datos insuficientes","No significativo"]);
 });
 it("uses initial capital and rejects gaps in matched periods",()=>{
 const p=[{date:"2020-01-01",a:110,b:100},{date:"2020-01-02",a:120,b:101},{date:"2020-01-03",a:130,b:102}];
 expect(pairedReturns(p,100)).toHaveLength(3);
 expect(matchedWindow(p,[{date:p[0].date,value:100},{date:p[2].date,value:102}])).toBeNull();
 expect(matchedWindow(p,p.map(x=>({date:x.date,value:x.b})))?.n).toBe(2);
 });
});
