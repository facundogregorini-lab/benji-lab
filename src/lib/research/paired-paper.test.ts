import {describe,it,expect} from "vitest";
import {evaluatePairedPaper,type PairedContract,type PaperEvidence} from "./paired-paper";
const h="a".repeat(64),anchor="2025-01-01",dates=Array.from({length:252},(_,i)=>new Date(Date.UTC(2025,0,i+2)).toISOString().slice(0,10));
const c:PairedContract={agent:"John",candidateId:h,championSource:"john-paper",championVersion:"v1",challengerSource:"candidate-paper",challengerVersion:"v2",executionHash:h,riskPolicyHash:h,anchor,expectedSessions:dates,familySize:5};
const evidence:PaperEvidence={source:c.championSource,version:c.championVersion,executionHash:h,riskPolicyHash:h,currency:"USD",mode:"paper",netOfFees:true,netOfAiCosts:true,verifiedBy:"fixture",sourceHash:h,points:[anchor,...dates].map((date,i)=>({date,nav:10000*Math.exp(i*.0002)}))};
const other:PaperEvidence={...evidence,source:c.challengerSource,version:c.challengerVersion,sourceHash:"b".repeat(64),points:[anchor,...dates].map((date,i)=>({date,nav:10000*Math.exp(i*.0008+Math.sin(i)*.0001)}))};
describe("matched paper challenger",()=>{
 it("blocks incompatible execution or incomplete calendar",()=>{expect(evaluatePairedPaper(c,evidence,{...other,executionHash:"c".repeat(64)}).status).toBe("blocked");expect(evaluatePairedPaper(c,evidence,{...other,points:other.points.slice(1)}).status).toBe("blocked");});
 it("requires human review even for an eligible prospective result",()=>{const r=evaluatePairedPaper(c,evidence,other);expect(r.status).toBe("review_ready");expect(r.promotionAllowed).toBe(false);});
});
