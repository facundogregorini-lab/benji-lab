import "server-only";
import {sql} from "@/lib/db";
import type {BenchySettings} from "./benchy-policy";
export {localScheduleParts,isBenchyDue,formatBenchyTime,availableSetBudget} from "./benchy-policy";
export type {BenchySettings} from "./benchy-policy";
export async function getBenchySettings():Promise<BenchySettings>{
 const [s]=await sql()<BenchySettings[]>`select enabled,benchy_enabled,benchy_frequency,benchy_hour,benchy_minute,benchy_weekday,benchy_monthday,benchy_set_budget_usd::float8,monthly_ai_budget_usd::float8,benchy_monthly_budget_usd::float8 from training_settings where id`;
 if(!s)throw Error("Training settings missing");return s;
}
