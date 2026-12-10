"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, usePlotArea, useYAxisScale } from "recharts";

export interface ChartSeries {
  key: string;
  name: string;
  color: string;
  dashed?: boolean;
  model?: string;
}

const RANGES = [
  { id: "7D", days: 5 },
  { id: "1M", days: 21 },
  { id: "3M", days: 63 },
  { id: "6M", days: 126 },
  { id: "1A", days: 252 },
  { id: "Todo", days: Infinity },
] as const;

const pct = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? "—" : `${x > 0 ? "+" : ""}${(x * 100).toFixed(d)}%`);
const shortDate = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("es-AR", { timeZone: "UTC", day: "2-digit", month: "short" });

/**
 * Rendimiento acumulado de cada participante vs. el S&P 500 (línea gris punteada de referencia).
 * Los puntos llegan como valor índice (V/V0); al cambiar el rango se re-basa al primer día visible,
 * así el % de cada línea es "desde el inicio del rango".
 */
export function CompetitionChart({ points, series }: { points: Record<string, number | string | null>[]; series: ChartSeries[] }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("Todo");

  const [hidden, setHidden] = useState<string[]>([]);
  const visible = series.filter(s => !hidden.includes(s.key));
  const data = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)!.days;
    const slice = Number.isFinite(days) ? points.slice(-(days + 1)) : points;
    const base: Record<string, number | null> = {};
    for (const s of series) base[s.key] = range==="Todo" ? 1 : (slice.find((p) => typeof p[s.key] === "number")?.[s.key] as number | undefined) ?? null;
    return slice.map((p) => {
      const row: Record<string, number | string | null> = { date: p.date as string };
      for (const s of series) {
        const v = p[s.key];
        const b = base[s.key];
        row[s.key] = typeof v === "number" && b ? v / b - 1 : null;
      }
      return row;
    });
  }, [points, series, range]);

  const lastIdx = (key: string) => {
    for (let i = data.length - 1; i >= 0; i--) if (typeof data[i][key] === "number") return i;
    return -1;
  };
  const finals = visible.map((s) => ({ ...s, i: lastIdx(s.key), v: (data[lastIdx(s.key)]?.[s.key] as number | undefined) ?? null }));

  return (
    <div>
            <div role="group" aria-label="Período del rendimiento" className="mb-3 flex items-center justify-between gap-1">
        {RANGES.map(r=><button key={r.id} type="button" onClick={()=>setRange(r.id)} aria-pressed={range===r.id} className={`min-h-9 rounded-full border px-2 text-xs sm:px-3 sm:text-sm font-medium ${range===r.id?"border-border-strong bg-panel-2 text-fg":"border-border text-muted hover:text-fg"}`}>{r.id==="Todo"?"Histórico":r.id}</button>)}
      </div>
      <div className="mb-2 grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
        {series.map(s => {
          const v = finals.find(f => f.key === s.key)?.v;
          const enabled = !hidden.includes(s.key);
          return <button key={s.key} type="button" aria-pressed={enabled} onClick={() => setHidden(h => enabled ? h.length < series.length - 1 ? [...h, s.key] : h : h.filter(k => k !== s.key))} className={`flex min-h-10 items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-xs sm:text-sm ${enabled?"border-border-strong bg-panel-2":"border-border opacity-50"}`}>
            <span className="h-3 w-3 shrink-0 rounded-full" style={{background:s.color}}/>
            <span><span className="block font-medium leading-tight">{s.name}</span></span>
            <span className="ml-1 tabular font-semibold" style={{color:s.color}}>{pct(v)}</span>
          </button>;
        })}
      </div>
      {data.length<2?<div className="flex h-[190px] items-center justify-center rounded-lg border border-dashed border-border text-center text-xs text-muted sm:h-[300px]"><div><p className="font-medium text-fg">Esperando primeras valuaciones</p><p className="mt-1">El rendimiento aparecerá aquí al registrarse.</p></div></div>:<div className="h-[205px] w-full sm:h-[370px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 18, right: 72, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="#23252a" vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} stroke="#8b8f98" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={32} />
            <YAxis tickFormatter={(v: number) => pct(v, 0)} stroke="#8b8f98" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={38} domain={["auto", "auto"]} />
            <ReferenceLine y={0} stroke="#3a3d44" />
            <Tooltip
              cursor={{ stroke: "#8b8f98", strokeWidth: 1 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs shadow-lg">
                    <div className="mb-1 text-[var(--muted)]">{shortDate(String(label))}</div>
                    {[...payload]
                      .filter((p) => typeof p.value === "number")
                      .sort((a, b) => (b.value as number) - (a.value as number))
                      .map((p) => {
                        const s = series.find((x) => x.key === p.dataKey)!;
                        return (
                          <div key={s.key} className="flex items-center justify-between gap-4">
                            <span className="flex items-center gap-1.5">
                              <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                              {s.name}{s.model ? " · " + s.model : ""}
                            </span>
                            <span className="tabular">{pct(p.value as number)}</span>
                          </div>
                        );
                      })}
                  </div>
                ) : null
              }
            />
            {finals.map((s) => (
              <Line
                key={s.key}
                type="linear"
                dataKey={s.key}
                name={s.name}
                stroke={s.color}
                strokeWidth={2}
                strokeDasharray={s.dashed ? "5 4" : undefined}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{ r: 4, stroke: "#111215", strokeWidth: 2 }}
                dot={(props: { cx?: number; cy?: number; index?: number }) => {
                  const { cx, cy, index } = props;
                  if (index !== s.i || cx == null || cy == null) return <g key={`${s.key}-${index}`} />;
                  return <circle key={`${s.key}-end`} cx={cx} cy={cy} r={4} fill={s.color} stroke="#111215" strokeWidth={2} />;
                }}
              />
            ))}
            <EndPills items={finals} />
          </LineChart>
        </ResponsiveContainer>
      </div>}

    </div>
  );
}

/** Etiquetas con el % final de cada línea, separadas verticalmente para que nunca se superpongan. */
function EndPills({ items }: { items: { key: string; color: string; v: number | null }[] }) {
  const y = useYAxisScale();
  const area = usePlotArea();
  if (!y || !area) return null;
  const H = 18;
  const GAP = 3;
  const pills = items
    .filter((s) => s.v != null)
    .map((s) => ({ ...s, y0: y(s.v!) as number, y: y(s.v!) as number }))
    .sort((a, b) => a.y0 - b.y0);
  for (let i = 1; i < pills.length; i++) pills[i].y = Math.max(pills[i].y, pills[i - 1].y + H + GAP);
  const bottom = area.y + area.height + H / 2;
  for (let i = pills.length - 1; i >= 0; i--) {
    const max = i === pills.length - 1 ? bottom : pills[i + 1].y - H - GAP;
    pills[i].y = Math.min(pills[i].y, max);
  }
  const x = area.x + area.width;
  return (
    <g>
      {pills.map((p) => {
        const text = pct(p.v, 1);
        const w = text.length * 6.4 + 12;
        return (
          <g key={p.key}>
            {Math.abs(p.y - p.y0) > 1 && <path d={`M${x + 4},${p.y0} L${x + 8},${p.y}`} stroke={p.color} strokeWidth={1} fill="none" />}
            <rect x={x + 8} y={p.y - H / 2} width={w} height={H} rx={H / 2} fill="#111215" stroke={p.color} strokeWidth={1.5} />
            <text x={x + 8 + w / 2} y={p.y + 4} textAnchor="middle" fontSize={11} fill="#e8e9ec" className="tabular">
              {text}
            </text>
          </g>
        );
      })}
    </g>
  );
}
