import "server-only";
import { experimentSeries } from "@/lib/portfolio/snapshots";
import { summarize, dailyReturns, align, type DailyPoint } from "@/lib/metrics/performance";
import { compareAgainstBenchmark, type SignificanceResult } from "@/lib/metrics/significance";
import { env } from "@/lib/env";
import { addDays } from "@/lib/calendar/time";

/** Colores categóricos validados (superficie oscura). El S&P no usa slot: línea de referencia gris punteada. */
export const SLOT_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05"] as const;
export const BENCHMARK_COLOR = "#9aa0ab";
export const colorFor = (slot: number | null | undefined) => SLOT_COLORS[((slot ?? 1) - 1) % SLOT_COLORS.length];

export interface CompetitorRow {
  id: string;
  key: string;
  name: string; // nombre exacto, p. ej. "GPT-6.2 Astra" o "Mi portfolio"
  kind: "ai_agent" | "human";
  model: string | null;
  color: string;
  startDate: string | null;
  value: number | null;
  cumulativeReturn: number | null;
  benchmarkSameWindow: number | null;
  excessReturn: number | null;
  maxDrawdown: number | null;
  sharpe: number | null;
  aiCost: number;
  netOfAiCost: number | null; // retorno neto descontando el costo de IA
  significance: SignificanceResult;
}

export interface CompetitionData {
  experiment: { name: string; status: string; startDate: string | null; isMock: boolean };
  /** Puntos en valor índice (V/V0). El cliente re-basa al inicio del rango elegido. */
  points: Record<string, number | string | null>[];
  benchmark: { key: string; name: string; color: string };
  rows: CompetitorRow[];
}

export async function loadCompetition(): Promise<CompetitionData | null> {
  const data = await experimentSeries();
  if (!data) return null;
  const rf = env().RISK_FREE_RATE_ANNUAL;
  const toPts = (s: { date: string; total_value: number }[]): DailyPoint[] => s.map((x) => ({ date: String(x.date).slice(0, 10), value: Number(x.total_value) }));
  const withBase = (pts: DailyPoint[], start: string | null, capital: number): DailyPoint[] => start && pts.length && pts[0].date === start && capital > 0 ? [{date:addDays(start,-1),value:capital},...pts] : pts;
  const bm = withBase(toPts(data.bmS),data.bm.start_date,data.bm.initial_capital);
  const bmByDate = new Map(bm.map((p) => [p.date, p.value]));
  const competitors = data.series.filter((s) => s.participant.kind !== "passive_benchmark" && s.participant.active !== false);

  const actives: number[][] = [];
  const pre = competitors.map((c) => {
    const pts = c.participant.start_date === data.exp.start_date ? withBase(toPts(c.snapshots),c.participant.start_date,c.participant.initial_capital) : toPts(c.snapshots);
    const bmWin = pts.map((p) => ({ date: p.date, value: bmByDate.get(p.date) })).filter((p): p is DailyPoint => p.value != null);
    const pAligned = pts.filter((p) => bmByDate.has(p.date));
    const a = align(dailyReturns(pAligned), dailyReturns(bmWin));
    actives.push(a.ra.map((r, i) => r - a.rb[i]));
    const sm = summarize(pAligned, bmWin, rf);
    const last = c.snapshots.at(-1);
    const aiCost = Number(last?.ai_cost_cum ?? 0);
    const v0 = pAligned[0]?.value ?? c.participant.initial_capital;
    const vN = pAligned.at(-1)?.value;
    return {
      id: c.participant.id,
      key: c.participant.slug,
      name: c.participant.display_name,
      kind: c.participant.kind as "ai_agent" | "human",
      model: c.participant.model,
      color: colorFor(c.participant.color_slot),
      startDate: c.participant.start_date ?? null,
      value: vN ?? null,
      cumulativeReturn: sm.cumulativeReturn,
      benchmarkSameWindow: sm.benchmarkCumulativeReturn,
      excessReturn: sm.excessReturn,
      maxDrawdown: pAligned.length > 1 ? sm.maxDrawdown : null,
      sharpe: sm.sharpe.value,
      aiCost,
      netOfAiCost: vN != null && v0 > 0 ? (vN - aiCost) / v0 - 1 : null,
    };
  });
  const sig = compareAgainstBenchmark(actives);
  const rows: CompetitorRow[] = pre.map((r, i) => ({ ...r, significance: sig[i] }));

  // Serie del gráfico: una fila por fecha, valor índice por participante (desde su propio inicio).
  const dates = [...new Set([...bm.map((p) => p.date), ...competitors.flatMap((c) => c.snapshots.map((s) => String(s.date).slice(0, 10)))])].sort();
  const idx = (pts: DailyPoint[]) => {
    const m = new Map<string, number>();
    const v0 = pts[0]?.value;
    if (v0) for (const p of pts) m.set(p.date, p.value / v0);
    return m;
  };
  const bmIdx = idx(bm);
  const cIdx = competitors.map((c) => ({ key: c.participant.slug, m: idx(c.participant.start_date === data.exp.start_date ? withBase(toPts(c.snapshots),c.participant.start_date,c.participant.initial_capital) : toPts(c.snapshots)) }));
  const points = dates.map((d) => {
    const row: Record<string, number | string | null> = { date: d, __bm: bmIdx.get(d) ?? null };
    for (const c of cIdx) row[c.key] = c.m.get(d) ?? null;
    return row;
  });

  return {
    experiment: { name: data.exp.name, status: data.exp.status, startDate: data.exp.start_date ?? null, isMock: data.exp.is_mock },
    points,
    benchmark: { key: "__bm", name: "S&P 500 (SPY, retorno total)", color: BENCHMARK_COLOR },
    rows,
  };
}
