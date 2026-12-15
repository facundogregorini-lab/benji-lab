import {describe,it,expect} from "vitest";
import {normalizePanel,PANEL_SYMBOLS} from "./sector-panel";
const dates=Array.from({length:2900},(_,i)=>new Date(Date.UTC(2019,0,i+2)).toISOString().slice(0,10)).filter(d=>d<="2026-12-10"&&![0,6].includes(new Date(d+"T12:00:00Z").getUTCDay()));
const data=Object.fromEntries(PANEL_SYMBOLS.map(s=>[s,dates.map(date=>({t:date+"T05:00:00Z",o:100,h:102,l:99,c:101,v:1000}))]));
describe("fixed sector panel",()=>{it("normalizes complete aligned data",()=>{const p=normalizePanel(data,dates.map(date=>({date})));expect(p.symbols).toHaveLength(12);expect(p.id).toBe(normalizePanel(data,dates.map(date=>({date}))).id);});it("rejects missing sessions",()=>{expect(()=>normalizePanel({...data,XLK:data.XLK.slice(1)},dates.map(date=>({date})))).toThrow();});});
