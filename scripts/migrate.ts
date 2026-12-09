/**
 * Aplica supabase/migrations/*.sql en orden, una sola vez cada una (tabla schema_migrations).
 * Uso: npm run db:migrate   (requiere DATABASE_URL; en Supabase usar la conexión directa o el pooler de sesión)
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL");
const db = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
const dir = join(process.cwd(), "supabase", "migrations");

async function main() {
  const exists = await db`select to_regclass('public.schema_migrations') as t`;
  const done = new Set<string>(exists[0].t ? (await db<{ version: string }[]>`select version from schema_migrations`).map((r) => r.version) : []);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const version = file.replace(/\.sql$/, "");
    if (done.has(version)) {
      console.log(`= ${file}`);
      continue;
    }
    await db.begin(async (tx) => {
      await tx.unsafe(readFileSync(join(dir, file), "utf8"));
      await tx`insert into schema_migrations (version) values (${version})`;
    });
    console.log(`+ ${file}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.end());
