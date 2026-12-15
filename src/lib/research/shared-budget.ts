export type ResearchReserve={globalCap:number;globalSpent:number;trainingMonthlyCap:number;trainingMonthlySpent:number;trainingLifetimeCap:number;trainingLifetimeSpent:number;benjiMonthlyCap:number;benjiMonthlySpent:number;researchMonthlySpent:number;setCap:number;setSpent:number;worstCaseUsd:number};
export function calculateResearchReserve(x:ResearchReserve){
 if(Object.values(x).some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0)||x.worstCaseUsd<=0)return {allowed:false,remainingUsd:0,reason:"Invalid or missing budget"};
 const remaining=Math.max(0,Math.min(x.globalCap-x.globalSpent,x.trainingMonthlyCap-x.trainingMonthlySpent,x.trainingLifetimeCap-x.trainingLifetimeSpent,x.benjiMonthlyCap-x.benjiMonthlySpent,10-x.researchMonthlySpent,Math.min(x.setCap,1)-x.setSpent));
 return {allowed:x.worstCaseUsd<=remaining,remainingUsd:remaining,reason:x.worstCaseUsd<=remaining?"Within all caps":"Shared budget exhausted"};
}
