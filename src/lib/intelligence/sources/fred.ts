import "server-only";
import { flags } from "@/lib/env";
import { fetchSeries, MACRO_SERIES } from "@/lib/integrations/fred";
import type { MacroSource } from "./types";

export const fredMacro: MacroSource = {
  id: "fred",
  series: MACRO_SERIES,
  isAvailable: () => flags.hasFred(),
  async getSeries(seriesId, asOf) {
    return (await fetchSeries(seriesId, 15, asOf)).map((o) => ({ seriesId, date: o.date, value: o.value, realtimeStart: o.realtime_start }));
  },
};
