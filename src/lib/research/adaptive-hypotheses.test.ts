import {describe,it,expect} from "vitest";
import {deriveNextHypotheses} from "./adaptive-hypotheses";
import {hypothesisId} from "./research-protocol";
const strategy={kind:"trend" as const,lookback:50};
const evidence=[{id:hypothesisId(strategy),strategy,status:"completed",development:{sharpe:1,drawdownPct:10,transactions:5}}];
describe("adaptive research",()=>{
 it("generates reproducible distinct neighboring hypotheses",()=>{const r=deriveNextHypotheses(evidence);expect(r.length).toBe(4);expect(r).toEqual(deriveNextHypotheses(evidence));expect(r.every(h=>hypothesisId(h.strategy)!==evidence[0].id)).toBe(true);});
 it("skips failed or inactive trials",()=>{expect(deriveNextHypotheses([{...evidence[0],status:"failed"}])).toEqual([]);});
});
