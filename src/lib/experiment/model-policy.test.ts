import { expect, it } from "vitest";
import { hasVerifiedDecisorPricing } from "./model-policy";

it("supports the new and legacy Astra models during rollout, without admitting unpriced models", () => {
  expect(hasVerifiedDecisorPricing("gpt-6.3-astra", "gpt-6.2-astra")).toBe(true);
  expect(hasVerifiedDecisorPricing("gpt-6.2-astra", "gpt-6.3-astra")).toBe(true);
  expect(hasVerifiedDecisorPricing("gpt-6.2-sol", "gpt-6.3-astra")).toBe(false);
  expect(hasVerifiedDecisorPricing("unknown", "gpt-6.3-astra")).toBe(false);
});
