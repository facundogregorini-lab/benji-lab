import "server-only";
import postgres from "postgres";
import { env } from "@/lib/env";

/**
 * Conexión servidor a Postgres (Supabase). Con el pooler de Supabase en modo transacción
 * (puerto 6543) las sentencias preparadas deben estar desactivadas.
 */
type Sql = postgres.Sql<Record<string, never>>;

const globalForDb = globalThis as unknown as { __alphaSql?: Sql };

export function sql(): Sql {
  if (!globalForDb.__alphaSql) {
    const url = env().DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL no está configurada");
    globalForDb.__alphaSql = postgres(url, {
      prepare: false,
      max: 5,
      idle_timeout: 20,
      connect_timeout: 15,
      types: {
        // numeric → number (los montos se redondean explícitamente donde corresponde)
        numeric: {
          to: 1700,
          from: [1700],
          serialize: (x: number) => String(x),
          parse: (x: string) => Number(x),
        },
        // bigint (bigserial, count) → number
        bigint: {
          to: 20,
          from: [20],
          serialize: (x: number) => String(x),
          parse: (x: string) => Number(x),
        },
        // date → string 'YYYY-MM-DD' (evita corrimientos de zona horaria)
        date: {
          to: 1082,
          from: [1082],
          serialize: (x: string) => x,
          parse: (x: string) => x,
        },
      },
    }) as unknown as Sql;
  }
  return globalForDb.__alphaSql;
}

export type { Sql };

export async function logError(source: string, err: unknown, context?: Record<string, unknown>) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[${source}]`, message, context ?? "");
  try {
    await sql()`insert into error_logs (source, message, context) values (${source}, ${message.slice(0, 4000)}, ${sql().json((context ?? {}) as never)})`;
  } catch {
    // sin base de datos: sólo consola
  }
}
