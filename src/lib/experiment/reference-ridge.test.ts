import {describe,it,expect} from "vitest";
import {Ridge4,rank01,dot} from "./reference-ridge";
describe("reference ridge",()=>{
 it("learns the direction of a known synthetic signal only after observation",()=>{
 const model=new Ridge4(),x=[[-.5,0,0,0],[.5,0,0,0]];
 expect(model.coefficients()).toBeNull();
 model.observe(x,[-.02,.02]);const b=model.coefficients()!;
 expect(model.cohorts).toBe(1);expect(dot(x[1],b)).toBeGreaterThan(dot(x[0],b));
 model.observe(x,[.02,-.02]);expect(model.coefficients()![0]).toBeCloseTo(0);
 });
 it("averages ties and rejects invalid training",()=>{
 expect(rank01([1,1,3])).toEqual([-.25,-.25,.5]);
 expect(()=>new Ridge4().observe([[0,0,0,0]],[NaN])).toThrow();
 });
});
