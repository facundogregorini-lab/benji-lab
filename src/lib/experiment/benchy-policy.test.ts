import {describe,it,expect} from "vitest";
import {isBenchyDue,localScheduleParts,availableSetBudget,type BenchySettings} from "./benchy-policy";
const s:BenchySettings={enabled:true,benchy_enabled:true,benchy_frequency:"daily",benchy_hour:9,benchy_minute:0,benchy_weekday:1,benchy_monthday:1,benchy_set_budget_usd:1,monthly_ai_budget_usd:10};
describe("Benji schedule and spending ceiling",()=>{
 it("starts at 09:00 Argentina and allows operational deferral for two hours",()=>{
 const due=new Date("2026-12-11T12:00:00Z");
 expect(localScheduleParts(due)).toMatchObject({date:"2026-12-11",hour:9,minute:0});
 expect(isBenchyDue(s,new Date("2026-12-11T11:59:59Z"))).toBe(false);
 expect(isBenchyDue(s,due)).toBe(true);
 expect(isBenchyDue(s,new Date("2026-12-11T13:45:00Z"))).toBe(true);
 expect(isBenchyDue(s,new Date("2026-12-11T14:00:00Z"))).toBe(false);
 });
 it("honors pause and weekly, weekday and monthly choices",()=>{
 const sat=new Date("2026-12-12T12:00:00Z"),mon=new Date("2026-12-14T12:00:00Z");
 expect(isBenchyDue(s,sat)).toBe(true);
 expect(isBenchyDue({...s,benchy_enabled:false},sat)).toBe(false);
 expect(isBenchyDue({...s,benchy_frequency:"weekdays"},sat)).toBe(false);
 expect(isBenchyDue({...s,benchy_frequency:"weekly"},mon)).toBe(true);
 expect(isBenchyDue({...s,benchy_frequency:"monthly",benchy_monthday:14},mon)).toBe(true);
 });
 it("never permits more than the smallest remaining limit; zero and invalid limits fail closed",()=>{
 expect(availableSetBudget([1,10,100])).toBe(1);
 expect(availableSetBudget([1,.15,100])).toBe(.15);
 expect(availableSetBudget([1,0,100])).toBe(0);
 expect(availableSetBudget([1,-2])).toBe(0);
 expect(availableSetBudget([1,NaN])).toBe(0);
 });
});
