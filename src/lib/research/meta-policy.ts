type Evidence={trials:number;eligible:number;bestStressExcess:number;pending:number;budgetVerified:boolean;fundamentalsVerified:boolean;fundamentalSampleComplete?:boolean;modelEnabled:boolean};
export function decideResearchNext(e:Evidence){
 if(!Number.isInteger(e.trials)||e.trials<0||!Number.isInteger(e.eligible)||e.eligible<0||e.eligible>e.trials||!Number.isInteger(e.pending)||e.pending<0||!Number.isFinite(e.bestStressExcess))throw Error("Invalid evidence");
 if(e.pending)return {action:"finish_pending",reason:"Reuse work before opening another family",paid:false};
 if(e.eligible)return {action:"prepare_prospective_review",reason:"Historical candidate requires frozen future protocol and independent paper execution",paid:false};
 if(!e.fundamentalsVerified)return e.fundamentalSampleComplete?{action:"expand_pit_universe",reason:"Initial SEC sample complete; require audited historical issuer membership and filing coverage before cross-sectional fundamental tests",paid:false}:{action:"verify_fundamentals",reason:"Expand information rather than repeatedly tune the same observed prices",paid:false};
 if(e.budgetVerified&&e.modelEnabled)return {action:"request_bounded_model_review",reason:"Only after actual shared budget reservation and human-approved activation",paid:false};
 return {action:"stop",reason:"No eligible candidates or verified new information; conserve budget",paid:false};
}
