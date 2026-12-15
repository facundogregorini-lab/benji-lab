import {describe,it,expect} from "vitest";
import {simulatePersistent,portfolioCatalog} from "./persistent-portfolio";
import {PANEL_SYMBOLS,type SectorPanel} from "./sector-panel";
const dates=Array.from({length:180},(_,i)=>new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10));
const panel={id:"fixture",dates,symbols:[...PANEL_SYMBOLS],series:Object.fromEntries(PANEL_SYMBOLS.map(s=>[s,dates.map((date,i)=>({date,open:100+i,close:100+i,high:100+i,low:100+i,volume:1}))])),classification:"exploratory",protocol:"fixed-sector-etf-panel-v1",source:"fixture"} as SectorPanel;
describe("persistent portfolio",()=>{
 it("keeps buy-and-hold shares and charges only entry and exit",()=>{const r=simulatePersistent(panel,121,179,"spy",10);expect(r.trades).toBe(2);expect(r.returnPct).toBeCloseTo((279/221*.999/1.001-1)*100,6);});
 it("does not trade a stable equal sector portfolio every day",()=>{const r=simulatePersistent(panel,121,179,"equal_sectors",10);expect(r.trades).toBe(22);});
 it("has fixed bounded catalog",()=>{expect(portfolioCatalog()).toHaveLength(36);});
});
