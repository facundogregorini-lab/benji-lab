import { describe,it,expect } from "vitest";
import { operationalAlerts } from "./operational-health";
const base={nowMs:Date.parse("2026-12-10T22:30:00Z"),date:"2026-12-10",startDate:"2026-12-10",active:true,paused:false,spent:1,budget:30,errors:0,jobs:[],isTradingDay:true,utcMinute:1350,reconciliation:null,unresolved:0};
describe("operational alerts",()=>{
 it("reports missing scheduled jobs after tolerance",()=>expect(operationalAlerts(base).map(x=>x.code)).toEqual(["prepare","analyze","close"]));
 it("does not flag jobs before their schedule",()=>expect(operationalAlerts({...base,utcMinute:650})).toEqual([]));
 it("does not flag missing jobs before start or on a holiday",()=>{expect(operationalAlerts({...base,date:"2026-12-09"})).toEqual([]);expect(operationalAlerts({...base,isTradingDay:false})).toEqual([])});
 it("warns at 80 percent and flags exhausted budget",()=>{expect(operationalAlerts({...base,spent:24,utcMinute:0})[0].severity).toBe("warning");expect(operationalAlerts({...base,spent:30,utcMinute:0})[0].severity).toBe("critical")});
 it("surfaces unresolved orders and reconciliation differences",()=>expect(operationalAlerts({...base,utcMinute:0,reconciliation:"mismatch",unresolved:2}).map(x=>x.code)).toEqual(["reconciliation","orders"]));
 it("distinguishes failed and stuck jobs",()=>{const jobs=[{job:"prepare",status:"failed",run_key:base.date,started_at:"2026-12-10T11:00:00Z",finished_at:null},{job:"analyze",status:"running",run_key:base.date,started_at:"2026-12-10T12:00:00Z",finished_at:null}];expect(operationalAlerts({...base,jobs}).slice(0,2).every(x=>x.severity==="critical")).toBe(true)});
});