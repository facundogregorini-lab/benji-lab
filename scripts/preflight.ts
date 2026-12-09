/** Read-only launch gate. Never creates, cancels or sends orders. No secret values are printed. */
import { env, flags, adminEmails } from "@/lib/env";
import { sql } from "@/lib/db";
import { verifyModel } from "@/lib/agent/runner";
import { getAccount, getPositions, listOrders, getClock } from "@/lib/integrations/alpaca/trading";
import { getLatestTrades } from "@/lib/integrations/alpaca/data";
import { createClient } from "@supabase/supabase-js";

type Check = { name: string; status: "ok" | "failed"; note: string };
const checks: Check[] = [];
async function check(name: string, fn: () => Promise<string> | string) {
  try { checks.push({ name, status: "ok", note: await fn() }); }
  catch { checks.push({ name, status: "failed", note: "Revisar configuración, permisos o disponibilidad del servicio. No se imprimen credenciales ni detalles sensibles." }); }
}
function requireCondition(value: unknown) {
  if (!value) throw new Error("preflight failed");
}
async function main() {
  const e = env();
  await check("Kill switch y modo", () => {
    requireCondition(flags.hardKillSwitch() && !flags.mocksAllowed() && e.ALLOW_MOCKS !== "true");
    return "KILL_SWITCH=true, ALLOW_MOCKS=false";
  });
  await check("Configuración", () => {
    requireCondition(flags.hasDatabase() && flags.hasOpenAI() && flags.hasAlpaca() && flags.hasSec() && flags.hasSupabaseAuth());
    requireCondition(e.CRON_SECRET && e.CRON_SECRET.length >= 32 && adminEmails().length > 0);
    requireCondition(e.APP_URL && new URL(e.APP_URL).protocol === "https:");
    return "Variables obligatorias presentes";
  });
  await check("Supabase Auth", async () => {
    requireCondition(e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    const supabase = createClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await supabase.auth.getSession();
    requireCondition(!error);
    // This only checks local SDK initialization. Live magic-link login is a separate acceptance test.
    return "Cliente configurado; falta validar login real por enlace mágico";
  });
  await check("Base de datos y administradores", async () => {
    const migrations = await sql()<{ version: string }[]>`select version from schema_migrations order by version`;
    requireCondition(migrations.length >= 4);
    const admins = await sql()<{ email: string }[]>`select lower(email) as email from app_admins`;
    requireCondition(adminEmails().every(email => admins.some(row => row.email === email)));
    const mocks = await sql()<{ n: number }[]>`select count(*)::int as n from experiments where is_mock`;
    requireCondition(mocks[0]?.n === 0);
    const mockBars = await sql()<{ n: number }[]>`select count(*)::int as n from price_bars where is_mock`;
    requireCondition(mockBars[0]?.n === 0);
    return "Migraciones presentes, administradores registrados, sin experimentos ni precios MOCK";
  });
  await check("OpenAI", async () => {
    const m = await verifyModel(e.OPENAI_MODEL);
    requireCondition(m.ok);
    return "Modelo disponible para la cuenta; falta ejecutar análisis real y contrastar consumo";
  });
  await check("Alpaca Paper: cuenta dedicada", async () => {
    const [account, positions, orders, clock] = await Promise.all([getAccount(), getPositions(), listOrders({ status: "open" }), getClock()]);
    requireCondition(account.status === "ACTIVE" && !account.trading_blocked && !account.account_blocked && account.currency === "USD");
    requireCondition(Number(account.cash) >= 10000 && positions.length === 0 && orders.length === 0);
    requireCondition(Number.isFinite(Date.parse(clock.timestamp)));
    return "Cuenta paper activa, USD >= 10.000, sin posiciones ni órdenes abiertas (preflight de lanzamiento)";
  });
  await check("Alpaca Market Data", async () => {
    const trades = await getLatestTrades(["SPY"]);
    requireCondition(Number.isFinite(trades.SPY?.p) && trades.SPY.p > 0 && Number.isFinite(Date.parse(trades.SPY.t)));
    return "Cotización SPY disponible";
  });
  console.table(checks);
  if (checks.some(c => c.status === "failed")) process.exitCode = 1;
}
main().catch(() => { console.error("Preflight fallido"); process.exitCode = 1; }).finally(async () => { if (flags.hasDatabase()) await sql().end(); });
