import {afterEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {alpacaTrading,alpacaData,withPaperAccount,assertPaperTradingUrl,hasPaperAccount} from "./client";
import {resetEnvCache} from "@/lib/env";
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();resetEnvCache()});
describe("paper account context",()=>{
 it("isolates concurrent account credentials and retains a shared market data account",async()=>{
  vi.stubEnv("ALPACA_API_KEY_ID","mock-main-key");vi.stubEnv("ALPACA_API_SECRET_KEY","mock-main-secret");
  vi.stubEnv("ALPACA_PAPER_2_KEY_ID","mock-two-key");vi.stubEnv("ALPACA_PAPER_2_SECRET_KEY","mock-two-secret");
  vi.stubEnv("ALPACA_PAPER_3_KEY_ID","mock-three-key");vi.stubEnv("ALPACA_PAPER_3_SECRET_KEY","mock-three-secret");resetEnvCache();
  const seen:Record<string,string>={};
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{const h=new Headers(init.headers);seen[new URL(url).pathname]=h.get("APCA-API-KEY-ID")??"";return new Response("{}",{status:200});}));
  await Promise.all([withPaperAccount(2,async()=>{await alpacaTrading("/v2/orders/two");await alpacaData("/v2/stocks/two");}),withPaperAccount(3,()=>alpacaTrading("/v2/orders/three"))]);
  await alpacaTrading("/v2/orders/main");
  expect(seen).toEqual({"/v2/orders/two":"mock-two-key","/v2/orders/three":"mock-three-key","/v2/stocks/two":"mock-main-key","/v2/orders/main":"mock-main-key"});
 });
 it("does not fall back to main credentials when another slot is missing",async()=>{
  vi.stubEnv("ALPACA_PAPER_4_KEY_ID","");vi.stubEnv("ALPACA_PAPER_4_SECRET_KEY","");resetEnvCache();
  expect(hasPaperAccount(4)).toBe(false);
  const fetch=vi.fn();vi.stubGlobal("fetch",fetch);
  await expect(withPaperAccount(4,()=>alpacaTrading("/v2/account"))).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
 });
 it("blocks live or foreign endpoints",()=>{expect(()=>assertPaperTradingUrl("https://api.alpaca.markets/v2/orders")).toThrow();expect(()=>assertPaperTradingUrl("https://example.com/v2/orders")).toThrow();});
});