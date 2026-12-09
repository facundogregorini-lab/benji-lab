/**
 * Datos de DEMOSTRACIÓN para ver el dashboard sin credenciales. Todo queda marcado is_mock=true y la
 * interfaz muestra un aviso "MOCK". Se niega a correr si ya existe un experimento real o en producción.
 * Usar en una base separada:  DATABASE_URL=.../alphalab_demo npm run demo:seed
 */
import { sql } from "@/lib/db";
import { flags } from "@/lib/env";
import { tradingDays } from "@/lib/calendar/market";
import { addDays, nyDate } from "@/lib/calendar/time";
import { defaultConfig } from "@/lib/experiment/config";

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

async function main() {
  if (!flags.mocksAllowed()) throw new Error("Requiere ALLOW_MOCKS=true fuera de producción");
  const db = sql();
  const real = await db`select id from experiments where not is_mock limit 1`;
  if (real.length) throw new Error("Existe un experimento real en esta base: no se siembran datos demo");
  const old = await db`select id from experiments limit 1`;
  if (old.length) throw new Error("La base ya tiene un experimento; usar una base vacía para la demo");

  const end = addDays(nyDate(), -1);
  const days = (await tradingDays(addDays(end, -270), end)).map((d) => d.date).slice(-180);
  const start = days[0];
  const cfg = { ...defaultConfig(), execution_mode: "paper" as const };
  const [exp] = await db<{ id: string }[]>`insert into experiments (name, status, start_date, initial_capital, benchmark_symbol, is_mock)
    values ('AI Alpha Lab — DEMO (datos sintéticos)', 'active', ${start}, 10000, 'SPY', true) returning id`;
  await db`insert into settings_versions (experiment_id, version, config, changed_by, reason) values (${exp.id}, 1, ${db.json(cfg)}, 'demo', 'Demo')`;
  const P = [
    { slug: "ai-main", kind: "ai_agent", name: "GPT-6.2 Astra", model: "gpt-6.2-astra", slot: 1, mu: 0.0007, sd: 0.012, b: 1.05, late: 0 },
    { slug: "ai-gpt-6.2-sol", kind: "ai_agent", name: "GPT-6.2 Sol", model: "gpt-6.2-sol", slot: 2, mu: 0.0002, sd: 0.011, b: 0.95, late: 40 },
    { slug: "human", kind: "human", name: "Mi portfolio", model: null, slot: 3, mu: 0.0004, sd: 0.013, b: 1.0, late: 0 },
  ];
  const r = rng(42);
  const spy = days.map(() => 0.0004 + 0.009 * gauss(r));
  const write = async (pid: string, from: number, rets: number[], aiCost: number) => {
    let v = 10000;
    for (let i = from; i < days.length; i++) {
      if (i > from) v *= 1 + rets[i];
      await db`insert into portfolio_snapshots (participant_id, date, total_value, cash, positions_value, positions, ai_cost_cum, daily_return, prices_as_of, price_source, is_mock)
        values (${pid}, ${days[i]}, ${v}, ${v * 0.05}, ${v * 0.95}, ${db.json([])}, ${aiCost * ((i - from) / days.length)}, ${i > from ? rets[i] : null}, ${days[i]}, 'MOCK sintético', true)`;
    }
  };
  const [bm] = await db<{ id: string }[]>`insert into participants (experiment_id, slug, kind, display_name, benchmark_symbol, initial_capital, start_date)
    values (${exp.id}, 'control-spy', 'passive_benchmark', 'Control pasivo SPY', 'SPY', 10000, ${start}) returning id`;
  await write(bm.id, 0, spy, 0);
  for (const p of P) {
    const [row] = await db<{ id: string }[]>`insert into participants (experiment_id, slug, kind, display_name, provider, model, initial_capital, color_slot, start_date)
      values (${exp.id}, ${p.slug}, ${p.kind}, ${p.name}, ${p.kind === "ai_agent" ? "openai" : null}, ${p.model}, 10000, ${p.slot}, ${days[p.late]}) returning id`;
    await write(row.id, p.late, spy.map((s) => p.mu + p.b * (s - 0.0004) + p.sd * 0.6 * gauss(r)), p.kind === "ai_agent" ? 110 : 0);
  }
  console.log(`Demo sembrada: ${days.length} días desde ${start} (todo marcado MOCK)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => sql().end());
