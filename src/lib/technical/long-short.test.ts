import {describe,it,expect} from "vitest";
import {signedTarget,signedRebalance,signedFillAccounting,exposureCap,directionalEnabled} from "./long-short";

describe("John production signed paper",()=>{
 it("scopes signed exposure and respects cadence caps and configured lower limits",()=>{
  expect(directionalEnabled("john")).toBe(true);expect(directionalEnabled("aurora")).toBe(true);expect(directionalEnabled("spy")).toBe(false);
  expect(signedTarget("john","daily",1,"sell")).toBe(-.2);
  expect(signedTarget("aurora","hourly",1,"sell")).toBe(-.1);
  expect(signedTarget("aurora","15min",.03,"buy")).toBe(.03);
  expect(signedTarget("another","daily",1,"sell")).toBe(0);
  expect(signedTarget("john","daily",1,"flat")).toBe(0);
  expect(signedTarget("john","daily",1,"hold")).toBeNull();
  expect(()=>exposureCap("john","daily",1.1)).toThrow();
 });
 it("opens a short from all cash, marks liability and covers at a lower price with both fees",()=>{
  const opened=signedRebalance(10000,0,-.2,100);
  expect(opened.fill?.side).toBe("sell");expect(opened.qty).toBeLessThan(0);expect(opened.cash).toBeGreaterThan(10000);
  expect(Math.abs(opened.qty)*100/(opened.cash+opened.qty*100)).toBeLessThanOrEqual(.2+1e-9);
  const closed=signedRebalance(opened.cash,opened.qty,0,90);
  expect(closed.fill?.side).toBe("buy");expect(closed.qty).toBe(0);expect(closed.cash).toBeGreaterThan(10000);
  const a=signedFillAccounting(0,0,opened.fill!);
  const b=signedFillAccounting(a.qty,a.basis,closed.fill!);
  expect(a.label).toBe("Abrir/ampliar corto");expect(b.label).toBe("Cerrar corto");
  expect(b.qty).toBe(0);expect(b.basis).toBe(0);expect(b.realized).toBeCloseTo(closed.cash-10000,7);
 });
 it("a rising price loses money on short, with correct reversal accounting",()=>{
  const opened=signedRebalance(10000,0,-.1,100);
  const reversed=signedRebalance(opened.cash,opened.qty,.1,110);
  expect(reversed.qty).toBeGreaterThan(0);
  const a=signedFillAccounting(0,0,opened.fill!);
  const b=signedFillAccounting(a.qty,a.basis,reversed.fill!);
  expect(b.realized).toBeLessThan(0);expect(b.label).toBe("Cerrar corto y abrir largo");
  expect(b.qty).toBeCloseTo(reversed.qty,7);
  const unrealized=b.qty*110-b.basis;
  expect(10000+b.realized+unrealized).toBeCloseTo(reversed.cash+reversed.qty*110,7);
 });
 it("reverses long to short, reconciles the original long P&L and requires positive collateral",()=>{
  const l=signedRebalance(10000,0,.2,100);
  const s=signedRebalance(l.cash,l.qty,-.2,105);
  const a=signedFillAccounting(0,0,l.fill!);const b=signedFillAccounting(a.qty,a.basis,s.fill!);
  expect(s.qty).toBeLessThan(0);expect(b.label).toBe("Cerrar largo y abrir corto");
  expect(10000+b.realized+b.qty*105-b.basis).toBeCloseTo(s.cash+s.qty*105,7);
  expect(()=>signedRebalance(100, -2,0,100)).toThrow();
 });
 it("leaves a flat account unchanged",()=>{expect(signedRebalance(10000,0,0,100)).toEqual({cash:10000,qty:0,fill:null});});
});
