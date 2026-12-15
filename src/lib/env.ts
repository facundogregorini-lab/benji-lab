import "server-only";
import { z } from "zod";

/**
 * Configuración de entorno (sólo servidor). Las claves nunca se exponen al cliente:
 * únicamente las variables NEXT_PUBLIC_* de Supabase (URL y clave pública) llegan al navegador.
 */
const schema = z.object({
  NODE_ENV: z.string().default("development"),
  APP_URL: z.string().optional(),

  DATABASE_URL: z.string().optional(),
  RESEARCH_DATABASE_URL: z.string().optional(),
  NEON_PRODUCTION_PROJECT_ID: z.string().default("wild-dawn-17467669"),
  NEON_USAGE_API_KEY: z.string().optional(),
  BENJI_RESEARCH_MIGRATION_ENABLED: z.enum(["true","false"]).default("false"),
  BENJI_HISTORICAL_ON_PRODUCTION: z.enum(["true","false"]).default("false"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  ADMIN_EMAILS: z.string().default(""),
  BENJI_GOOGLE_SIGNIN_ENABLED: z.enum(["true","false"]).default("false"),
  NEON_AUTH_BASE_URL: z.string().optional(),
  NEON_AUTH_COOKIE_SECRET: z.string().optional(),

  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-6.3-astra"),
  // Precios USD por 1M tokens (verificados el 14-dic-2026 para gpt-6.3-astra, tier estándar ≤272K).
  OPENAI_PRICE_INPUT_PER_MTOK: z.coerce.number().default(8),
  OPENAI_PRICE_CACHED_INPUT_PER_MTOK: z.coerce.number().default(0.4),
  OPENAI_PRICE_CACHE_WRITE_PER_MTOK: z.coerce.number().default(10),
  OPENAI_PRICE_OUTPUT_PER_MTOK: z.coerce.number().default(40),

  ALPACA_API_KEY_ID: z.string().optional(),
  ALPACA_API_SECRET_KEY: z.string().optional(),
  ALPACA_DATA_FEED_HISTORICAL: z.enum(["sip", "iex"]).default("sip"),
  ALPACA_DATA_FEED_LATEST: z.enum(["iex", "sip", "delayed_sip"]).default("iex"),

  SEC_USER_AGENT: z.string().optional(),
  FRED_API_KEY: z.string().optional(),
  RALLIES_API_KEY: z.string().optional(),
  RALLIES_RESEARCH_ENABLED: z.enum(["true", "false"]).default("false"),
  RALLIES_BENCHMARK_ENABLED: z.enum(["true", "false"]).default("false"),
  AI_COMMITTEE_ENABLED: z.enum(["true", "false"]).default("false"),

  CRON_SECRET: z.string().optional(),
  // Forzado global: si es "true", ninguna orden nueva se envía (independiente de Settings).
  KILL_SWITCH: z.string().optional(),
  // Sólo para desarrollo: habilita proveedores simulados claramente marcados como MOCK.
  ALLOW_MOCKS: z.string().optional(),
  RISK_FREE_RATE_ANNUAL: z.coerce.number().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;
export function env(): Env {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}

/** Sólo para pruebas. */
export function resetEnvCache() {
  cached = null;
}

export const flags = {
  mocksAllowed: () => env().ALLOW_MOCKS === "true" && env().NODE_ENV !== "production",
  hardKillSwitch: () => env().KILL_SWITCH !== "false" || (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "production"),
  hasOpenAI: () => Boolean(env().OPENAI_API_KEY),
  hasAlpaca: () => Boolean(env().ALPACA_API_KEY_ID && env().ALPACA_API_SECRET_KEY),
  hasDatabase: () => Boolean(env().DATABASE_URL),
  hasSec: () => Boolean(env().SEC_USER_AGENT),
  hasFred: () => Boolean(env().FRED_API_KEY),
  hasNeonAuth: () => Boolean(env().NEON_AUTH_BASE_URL && (env().NEON_AUTH_COOKIE_SECRET?.length ?? 0) >= 32),
  hasSupabaseAuth: () => Boolean(env().NEXT_PUBLIC_SUPABASE_URL && env().NEXT_PUBLIC_SUPABASE_ANON_KEY),
};

export function adminEmails(): string[] {
  return env()
    .ADMIN_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}
