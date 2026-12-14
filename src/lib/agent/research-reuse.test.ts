import {describe,it,expect} from "vitest";
import {researchPlanKey,parseResearchPlan,withinRetryWindow} from "./research-reuse";
const make=(news:string,budget:number,holding=1)=>"snapshot\n"+JSON.stringify({data_cutoff:{prices_through:"2026-12-11",news_until:news},portfolio:{holding},budget:{remaining_month_usd:budget},candidates:["A","B"]});
describe("guarded Sol research plan reuse",()=>{
 it("ignores only budget and news clock; holds market/portfolio/policy fixed",()=>{
  const a=researchPlanKey(make("2026-12-14T12:00:00Z",4),{model:"sol"});
  expect(a).toBeTruthy();
  expect(researchPlanKey(make("2026-12-14T12:10:00Z",3),{model:"sol"})).toBe(a);
  expect(researchPlanKey(make("2026-12-14T12:10:00Z",3,2),{model:"sol"})).not.toBe(a);
  expect(researchPlanKey(make("2026-12-14T12:10:00Z",3),{model:"other"})).not.toBe(a);
 });
 it("rejects stale, future or invalid cutoffs",()=>{
  expect(withinRetryWindow("2026-12-14T12:00:00Z","2026-12-14T14:00:00Z")).toBe(true);
  expect(withinRetryWindow("2026-12-14T12:00:00Z","2026-12-14T14:00:01Z")).toBe(false);
  expect(withinRetryWindow("2026-12-14T12:00:00Z","2026-12-14T11:00:00Z")).toBe(false);
  expect(withinRetryWindow("bad","bad")).toBe(false);
 });
 it("fails closed for malformed, unapproved, oversized or empty plans",()=>{
  expect(parseResearchPlan({requests:[{name:"get_news",arguments_json:'{"symbol":"AAPL"}'}]},["get_news"],1)).not.toBeNull();
  for(const requests of [[],[{name:"write",arguments_json:"{}"}],[{name:"get_news",arguments_json:"bad"}],[{name:"get_news",arguments_json:"[]"}]])expect(parseResearchPlan({requests},["get_news"],1)).toBeNull();
 });
});
