import "server-only";
import { sql } from "@/lib/db";
import { env, flags } from "@/lib/env";
import { defaultConfig } from "./config";
import { getConfig, getCurrentExperiment, getParticipants, saveConfig } from "@/lib/data/repo";
import { tradingDayInfo } from "@/lib/calendar/market";
import { nyDate } from "@/lib/calendar/time";

export const INITIAL_CAPITAL = 10_000;

/**
 * Crea el experimento en estado 'draft' (permite análisis dry-run sin capital comprometido).
 * Participantes: la cartera de IA y la cartera de control pasiva en SPY. Para sumar modelos en el
 * futuro se agregan participantes nuevos, sin alterar los existentes.
 */
export async function ensureExperiment(actor = "system:setup") {
  const existing = await getCurrentExperiment();
  if (existing) return existing;
  const cfg = { ...defaultConfig(), model: env().OPENAI_MODEL, kill_switch: true };
  const isMock = !flags.hasOpenAI() || !flags.hasAlpaca();
  const exp = await sql().begin(async (tx) => {
    const [e] = await tx<{ id: string }[]>`
      insert into experiments (name, status, initial_capital, benchmark_symbol, is_mock)
      values ('AI Alpha Lab — MVP v1', 'draft', ${INITIAL_CAPITAL}, 'SPY', ${isMock && flags.mocksAllowed()}) returning id`;
    await tx`insert into participants (experiment_id, slug, kind, display_name, provider, model, initial_capital, color_slot)
      values (${e.id}, 'ai-main', 'ai_agent', ${modelDisplayName(cfg.model)}, 'openai', ${cfg.model}, ${INITIAL_CAPITAL}, 1)`;
    await tx`insert into participants (experiment_id, slug, kind, display_name, benchmark_symbol, initial_capital)
      values (${e.id}, 'control-spy', 'passive_benchmark', 'Control pasivo SPY', 'SPY', ${INITIAL_CAPITAL})`;
    return e;
  });
  await saveConfig(exp.id, cfg, actor, "Configuración inicial del experimento");
  return (await getCurrentExperiment())!;
}

/**
 * Inicio formal del experimento (acción explícita del usuario; irreversible):
 *  - fija start_date (día hábil de NY), deposita USD 10.000 virtuales en cada participante,
 *  - pasa execution_mode a 'paper'. Desde ese día, cartera IA y control SPY corren en paralelo.
 */
export async function startExperiment(startDate: string, actor: string) {
  const exp = await getCurrentExperiment();
  if (!exp) throw new Error("No existe experimento");
  if (exp.status !== "draft") throw new Error(`El experimento ya fue iniciado (${exp.status})`);
  if (!flags.hasAlpaca() || !flags.hasOpenAI()) throw new Error("Se requieren credenciales reales de Alpaca y OpenAI para iniciar");
  const day = await tradingDayInfo(startDate);
  if (!day) throw new Error(`${startDate} no es día hábil bursátil`);
  if (startDate < nyDate()) throw new Error("La fecha de inicio no puede estar en el pasado");

  const participants = (await getParticipants(exp.id)).filter((p) => p.active !== false);
  if (participants.filter(p=>p.kind!=="passive_benchmark").length !== 1 || !participants.some(p=>p.slug==="ai-main")) throw new Error("V1.3 requiere una cuenta paper dedicada sólo a Astra");
  const verified = await sql()`select 1 from agent_runs where experiment_id=${exp.id} and status='succeeded' and dry_run and not is_mock and output_valid is true limit 1`;
  if (!verified.length) throw new Error("Primero completá un análisis real dry-run exitoso");
  await sql().begin(async (tx) => {
    const locked = await tx<{status:string}[]>`select status from experiments where id=${exp.id} for update`;
    if (locked[0]?.status!=="draft") throw new Error("El experimento ya fue iniciado");
    await tx`update experiments set status = 'active', start_date = ${startDate} where id = ${exp.id}`;
    for (const p of participants) {
      await tx`update participants set start_date = ${startDate} where id = ${p.id}`;
      await tx`insert into ledger_entries (participant_id, entry_type, amount, occurred_at, trade_date, external_ref, note)
        values (${p.id}, 'deposit', ${p.initial_capital}, (${startDate}::date + time '09:00') at time zone 'America/New_York', ${startDate}, ${`deposit:initial:${p.id}`},
          'Capital inicial virtual del experimento')`;
    }
    await tx`insert into methodology_changes (experiment_id, category, description, actor)
      values (${exp.id}, 'other', ${`Inicio formal del experimento el ${startDate} con USD ${INITIAL_CAPITAL} por participante`}, ${actor})`;
  });
  const { config } = await getConfig(exp.id);
  await saveConfig(exp.id, { ...config, execution_mode: "paper", kill_switch: true }, actor, "Inicio del experimento: modo paper");
  return getCurrentExperiment();
}

/** "gpt-6.2-astra" → "GPT-6.2 Astra" (nombre visible del modelo exacto). */
export function modelDisplayName(model: string): string {
  return model
    .split("-")
    .map((part, i) => (i === 0 && /^gpt$/i.test(part) ? "GPT" : /^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join("-")
    .replace(/^GPT-(\d[\d.]*)-/, "GPT-$1 ");
}

/**
 * Agrega un participante (otro modelo de IA o la cartera manual del usuario).
 * Si el experimento ya está activo, empieza HOY con USD 10.000 (su comparación con SPY usa sólo
 * fechas en común). Su historia es independiente: no altera a los demás participantes.
 */
export async function addParticipant(input: { kind: "ai_agent" | "human"; model?: string; displayName?: string }, actor: string) {
  const exp = await getCurrentExperiment();
  if (!exp) throw new Error("No existe experimento");
  const parts = await getParticipants(exp.id);
  if (input.kind === "human" && parts.some((p) => p.kind === "human")) throw new Error("Ya existe tu cartera manual");
  if (input.kind === "ai_agent") {
    if (!input.model) throw new Error("Indicar el identificador exacto del modelo");
    if (parts.some((p) => p.kind === "ai_agent" && p.model === input.model)) throw new Error("Ese modelo ya participa");
  }
  const slot = Math.max(0, ...parts.map((p) => p.color_slot ?? 0)) + 1;
  if (slot > 4) throw new Error("Máximo 4 participantes además del S&P (legibilidad del gráfico)");
  const slug = input.kind === "human" ? "human" : `ai-${input.model!.replace(/[^a-z0-9.]+/gi, "-").toLowerCase()}`;
  const name = input.displayName?.trim() || (input.kind === "human" ? "Mi portfolio" : modelDisplayName(input.model!));
  const start = exp.status === "active" ? nyDate() : null;
  await sql().begin(async (tx) => {
    const [p] = await tx<{ id: string }[]>`
      insert into participants (experiment_id, slug, kind, display_name, provider, model, initial_capital, color_slot, start_date)
      values (${exp.id}, ${slug}, ${input.kind}, ${name}, ${input.kind === "ai_agent" ? "openai" : null}, ${input.model ?? null}, ${INITIAL_CAPITAL}, ${slot}, ${start})
      returning id`;
    if (start) {
      await tx`insert into ledger_entries (participant_id, entry_type, amount, occurred_at, trade_date, external_ref, note)
        values (${p.id}, 'deposit', ${INITIAL_CAPITAL}, now(), ${start}, ${`deposit:initial:${p.id}`}, 'Capital inicial virtual del participante')`;
    }
    await tx`insert into methodology_changes (experiment_id, category, description, actor)
      values (${exp.id}, 'other', ${`Nuevo participante: ${name} (${input.kind}${input.model ? `, ${input.model}` : ""})${start ? ` desde ${start}` : ""}`}, ${actor})`;
  });
}
