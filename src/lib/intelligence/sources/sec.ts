import "server-only";
import { flags } from "@/lib/env";
import { companyFactsUrl, fetchCompanyFacts, fetchCompanyTickers } from "@/lib/integrations/sec/edgar";
import { extractFundamentals } from "@/lib/integrations/sec/fundamentals";
import type { FundamentalsSource } from "./types";

export const secFundamentals: FundamentalsSource = {
  id: "sec-edgar-xbrl",
  isAvailable: () => flags.hasSec(),
  async getIdentifiers() {
    const m = await fetchCompanyTickers();
    return new Map([...m].map(([sym, v]) => [sym, { id: v.cik, name: v.title }]));
  },
  async getFundamentals(cik, asOf) {
    const cf = await fetchCompanyFacts(cik);
    return { data: extractFundamentals(cf, asOf), sourceUrl: companyFactsUrl(cik) };
  },
};
