/**
 * Primer análisis de inversión en modo DRY-RUN (no envía órdenes).
 * - Con credenciales reales (OPENAI_API_KEY, ALPACA_*, SEC_USER_AGENT): usa datos y modelo reales.
 * - Sin ellas y con ALLOW_MOCKS=true: usa precios sintéticos y un agente de reglas, TODO marcado como MOCK.
 * Uso: npm run dry-run
 */
import { flags } from "@/lib/env";
import { sql } from "@/lib/db";
import { runJob, todayNY } from "@/lib/jobs/routines";
import { runAnalysis } from "@/lib/experiment/analysis";
import { tradingDays } from "@/lib/calendar/market";
import { nextTradingDay, previousTradingDay } from "@/lib/calendar/schedule";
import { addDays } from "@/lib/calendar/time";

async function main() {
  const today = todayNY();
  console.log(`Credenciales: OpenAI=${flags.hasOpenAI()} Alpaca=${flags.hasAlpaca()} SEC=${flags.hasSec()} FRED=${flags.hasFred()} · mocks=${flags.mocksAllowed()}`);
  const prep = await runJob("prepare", { today, force: true, trigger: "manual", deadline: Date.now() + 15 * 60_000 });
  console.log("prepare:", JSON.stringify(prep).slice(0, 600));
  const days = await tradingDays(addDays(today, -15), addDays(today, 15));
  const tradingDate = days.some((d) => d.date === today) ? today : nextTradingDay(days, today)!;
  const cutoff = previousTradingDay(days, tradingDate)!;
  const r = await runAnalysis({ runType: "manual", tradingDate, cutoffDate: cutoff, isScheduledRebalance: true, forceDryRun: true, actor: "script:dry-run" });
  console.log("análisis:", JSON.stringify(r, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => sql().end());
