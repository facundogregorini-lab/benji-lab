import {describe,expect,it} from "vitest";
import {directionalStudy,type DirectionalBar,type DirectionalEvent} from "./directional-study";
const day="2026-12-11";
const bars:DirectionalBar[]=[
 {t:day+"T14:30:00Z",session:day,o:100,c:100,lastInSession:false},
 {t:day+"T14:45:00Z",session:day,o:100,c:90,lastInSession:false},
 {t:day+"T15:00:00Z",session:day,o:90,c:80,lastInSession:true},
];
const sell:DirectionalEvent={at:day+"T14:31:00Z",session:day,action:"sell",exposure:1};
describe("John directional shadow",()=>{
 it("can profit from a sell signal starting with cash while long-only remains flat",()=>{
  const r=directionalStudy([sell],bars,"daily");
  expect(r.longOnly.returnPct).toBe(0);
  expect(r.longShort.returnPct).toBeGreaterThan(0);
  expect(r.longShort.endingShares).toBeLessThan(0);
  expect(r.horizons[0].shortSamples).toBe(1);
  expect(r.horizons[0].meanShortNetPct).toBeCloseTo(19.82);
 });
 it("closes intraday shorts at scheduled session close and charges both sides",()=>{
  const r=directionalStudy([sell],bars,"intraday");
  expect(r.longShort.endingShares).toBe(0);
  expect(r.longShort.transactions).toBe(2);
  expect(r.longShort.returnPct).toBeCloseTo(1.9818,3);
  expect(r.horizons[0].samples).toBe(1);
  expect(r.horizons[0].netHitRatePct).toBe(100);
 });
 it("does not fill at or before the recorded decision timestamp",()=>{
  const r=directionalStudy([{...sell,at:bars[2].t}],bars,"intraday");
  expect(r.eligibleEvents).toBe(0);expect(r.longShort.returnPct).toBeNull();expect(r.horizons[0].pending).toBe(1);
 });
 it("does not carry intraday decisions into a later session",()=>{
  const next={...bars[0],t:"2026-12-14T14:30:00Z",session:"2026-12-14",lastInSession:true};
  const r=directionalStudy([{...sell,at:day+"T15:01:00Z"}],[...bars,next],"intraday");
  expect(r.expiredEvents).toBe(1);expect(r.longShort.transactions).toBe(0);
 });
 it("hold creates no position or directional sample",()=>{
  const r=directionalStudy([{...sell,action:"hold"}],bars,"daily");
  expect(r.longShort.transactions).toBe(0);expect(r.horizons[0].samples).toBe(0);
 });
});