import {describe,it,expect} from "vitest";
import {FIRST,oneChange,specId,normalize,simulate,SYMBOLS,type Bar} from "./john-intraday";
const session={date:"2026-06-01",open:"09:30",close:"16:00"};
const bars=Array.from({length:26},(_,i)=>{const o=100+i*.5,c=o+.4;return {t:new Date(Date.parse("2026-06-01T13:30:00Z")+i*900000).toISOString(),o,h:c+.1,l:o-.1,c,v:1000} as Bar});
const panel=()=>Object.fromEntries(SYMBOLS.map(s=>[s,bars.map(b=>({...b}))]));
describe("John sequential protocol",()=>{
 it("rejects missing bars instead of imputing",()=>{const p=panel();p.SPY.pop();expect(()=>normalize(p,[session])).toThrow("Incomplete session");});
 it("changes only one parameter and hashes canonical fields",()=>{expect(oneChange(FIRST.spec,{...FIRST.spec,frequency:15})).toBe(true);expect(oneChange(FIRST.spec,{...FIRST.spec,frequency:15,horizon:240})).toBe(false);expect(specId(FIRST.spec)).toBe(specId({...FIRST.spec}));});
 it("uses delayed fills, no overlapping positions, and charges round trip costs",()=>{const d=normalize(panel(),[session]);const a=simulate(d,FIRST.spec,0),b=simulate(d,FIRST.spec,10);expect(a.trades).toBe(20);expect(a.directionalAccuracy).toBe(1);expect(b.portfolio.returnPct).toBeLessThan(a.portfolio.returnPct);expect(b.portfolio.returnPct).toBeCloseTo(b.matched.returnPct,8);});
});
