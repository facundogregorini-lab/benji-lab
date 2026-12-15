// Manual invocation only; no schedules. Requires explicit environment opt-in.
import {runBenjiModelPlan} from "../src/lib/research/model-provider";
const family=process.argv[2];
if(!family)throw Error("Missing family id");
runBenjiModelPlan(family).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(String(e));process.exitCode=1;});
