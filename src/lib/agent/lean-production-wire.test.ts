import {describe,it,expect} from "vitest";
import {leanWireEnabled,researchSnapshotWire,selectResearchEvidence} from "./lean-production-wire";
const buffy="a8c68529-4a50-4458-a1f8-058f3d3dd826",cliff="88c3d0a4-427e-40d7-8852-9a65e8bd2557";
describe("production lean wire migration",()=>{
 it("scopes new live runs and preserves previously journaled protocol",()=>{
  expect(leanWireEnabled(buffy,undefined,true)).toBe(true);
  expect(leanWireEnabled(cliff,undefined,true)).toBe(true);
  expect(leanWireEnabled("john",undefined,true)).toBe(false);
  expect(leanWireEnabled(buffy,undefined,false)).toBe(false);
  expect(leanWireEnabled(buffy,{},true)).toBe(false);
  expect(leanWireEnabled(buffy,{lean_wire_v1:true},true)).toBe(true);
 });
 it("passes the complete Sol snapshot as structured data, with unchanged fallback",()=>{
  const data={market:{price:123.456},news:"quoted \" text",holdings:[{symbol:"A",value:null}]};
  const input="Datos disponibles (JSON). Fecha de corte: 2026-12-11.\n"+JSON.stringify(data);
  expect(researchSnapshotWire(input,true)).toEqual({description:input.split("\n")[0],data});
  expect(researchSnapshotWire(input,false)).toBe(input);
  expect(researchSnapshotWire("legacy input",true)).toBe("legacy input");
 });
 it("never changes which raw evidence fits the existing research cap",()=>{
  const raw=JSON.stringify({weekly_closes:Array.from({length:60},(_,i)=>({date:"2026-12-11",close:i+.123}))});
  const packed=selectResearchEvidence(raw,"get_price_history",0,raw.length,true);
  expect(packed.included).toBe(true);expect(packed.used).toBe(raw.length);expect(packed.wire.length).toBeLessThan(raw.length);
  expect(selectResearchEvidence(raw,"get_price_history",1,raw.length,true).included).toBe(false);
  expect(selectResearchEvidence(raw,"get_price_history",0,raw.length,false).wire).toBe(raw);
 });
});
