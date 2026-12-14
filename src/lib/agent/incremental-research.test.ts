import {describe,expect,it} from "vitest";
import {buildIncrementalResearchInput,type IncrementalBaseline} from "./incremental-research";
const identity={participantId:"buffy",experimentId:"e",settingsVersion:1,promptVersion:"v",model:"astra"};
const plan={requests:[{name:"get_news",arguments_json:'{"symbol":"A"}'}]};
const large="x".repeat(3000);
const make=(day:string,price:string,candidates:unknown[],overrides:Record<string,unknown>={})=>"snapshot\n"+JSON.stringify({trading_date:day,run_type:"daily",is_scheduled_rebalance:false,data_cutoff:{news_until:day+"T13:00:00Z",prices_through:price},universe:{size:500},data_sources:{sec:"EDGAR"},market:{x:1},portfolio:{cash:100},holdings_screen:[],candidates,...overrides});
const old=make("2026-12-11","2026-12-10",[{symbol:"A",text:large},{symbol:"B",v:1},{symbol:"C"}]);
const now=make("2026-12-14","2026-12-11",[{symbol:"A",text:large},{symbol:"B",v:2},{symbol:"D"}]);
const prior:IncrementalBaseline={identity,input:old,plan,valid:true};
describe("incremental daily planner challenger",()=>{
 it("preserves all changed candidate rows, removed and unchanged identities and full market/portfolio",()=>{
 const result=JSON.parse(buildIncrementalResearchInput(now,identity,prior,["get_news"],12)!);
 expect(result.candidates).toEqual([{symbol:"B",v:2},{symbol:"D"}]);
 expect(result.incremental_planner.unchanged_candidate_symbols).toEqual(["A"]);
 expect(result.incremental_planner.removed_candidate_symbols).toEqual(["C"]);
 expect(result.incremental_planner.current_candidate_order).toEqual(["A","B","D"]);
 expect(result.portfolio).toEqual({cash:100});expect(result.market).toEqual({x:1});
 });
 it("falls back for weekly, rebalance, stale, future or changed identity",()=>{
 for(const input of [make("2026-12-14","2026-12-11",[{symbol:"A",text:large}],{run_type:"weekly"}),make("2026-12-14","2026-12-11",[{symbol:"A",text:large}],{is_scheduled_rebalance:true}),make("2026-12-20","2026-12-19",[{symbol:"A",text:large}]),old])expect(buildIncrementalResearchInput(input,identity,prior,["get_news"],12)).toBeNull();
 expect(buildIncrementalResearchInput(now,{...identity,participantId:"cliff"},prior,["get_news"],12)).toBeNull();
 expect(buildIncrementalResearchInput(now,identity,{...prior,valid:false},["get_news"],12)).toBeNull();
 });
 it("does not use a packet if it is larger than full input",()=>expect(buildIncrementalResearchInput(make("2026-12-14","2026-12-11",[{symbol:"Z"}]),identity,prior,["get_news"],12)).toBeNull());
});
