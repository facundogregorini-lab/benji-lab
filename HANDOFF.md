# HANDOFF — AI Alpha Lab (MVP v1)

> Documento vivo para continuar el desarrollo desde otra persona o asistente. Actualizarlo en cada commit relevante.
> Última actualización: 2026-12-09.

## 1. Estado en una línea
MVP funcional y desplegable en **modo dry-run/paper**: compila (`next build`), 46 pruebas en verde, primer análisis
dry-run ejecutado localmente con datos MOCK (faltan credenciales reales). **Trading real: no existe en el código.**

## 2. Repositorio y rama
- Repo: `facundogregorini-lab/benji-lab` · rama de trabajo: **`claude/gallant-franklin-7p5cya`** (no hay PR abierto).
- Commits (más reciente arriba):
  | Commit | Contenido |
  |---|---|
  | `9cfd39d` | Órdenes manuales: turnover 30 días y fraccionabilidad igual que la IA |
  | `f320213` | Migración 0004: esquema preparado para multiusuario / mandatos / cuenta de broker por cartera |
  | `a96b259` | Fuentes de inteligencia desacopladas (adaptadores + registro, listo para Rallies MCP) |
  | `e1c8252` | Adaptadores de broker intercambiables (Alpaca paper) y motor de ejecución desacoplado |
  | `465cee0` | MVP base: esquema, inteligencia, agente, riesgo, ejecución, métricas, competencia, dashboard, cron, docs |

## 3. Cómo continuar (checklist para el próximo asistente)
1. Leer `AGENTS.md` (Next.js 16.5 con cambios: `proxy.ts` en vez de middleware, `PageProps`/`LayoutProps` globales;
   consultar `node_modules/next/dist/docs/` antes de escribir código de Next).
2. `npm install` (usa `.npmrc` con `legacy-peer-deps`).
3. Base local: cualquier Postgres 16. `DATABASE_URL=... npm run db:migrate`.
4. `.env.local` mínimo para desarrollo sin credenciales: `DATABASE_URL`, `ALLOW_MOCKS=true`, `CRON_SECRET` (≥16 chars).
5. Verificar: `npm run typecheck && npm test && npm run lint && npm run build`.
6. `npm run dry-run` → análisis completo sin enviar órdenes. `npm run dev` → dashboard (sin Supabase, acceso dev local).
7. Demo visual: base vacía aparte + `npm run demo:seed` (datos sintéticos, siempre marcados MOCK).
8. Nunca commitear `.env*` (sólo `.env.example`). Nunca agregar URLs de trading real.

## 4. Arquitectura (decisiones clave)
```
cron (Vercel, UTC) ──► /api/cron/[job] (Bearer CRON_SECRET) ──► jobs/routines.ts (calendario NYSE, lock por job_runs)
  prepare  → intelligence/refresh.ts ──► intelligence/sources/* (adaptadores: precios, noticias, fundamentales, macro, research)
  analyze  → experiment/analysis.ts  ──► agent/* (OpenAI Responses, JSON Schema estricto) ──► risk/engine.ts ──► orders (pending)
  execute  → execution/engine.ts     ──► brokers/* (BrokerAdapter; hoy alpaca-paper) ──► ledger_entries (fills)
  close    → snapshots, benchmark SPY total return, dividendos, conciliación
  monthly  → informe mensual (sin IA)
dashboard (app/(dashboard)) ── lectura vía DATABASE_URL en el servidor; acciones con Server Actions + requireAdmin
```
- **Fuente de verdad del capital:** ledger interno por participante (USD 10.000 c/u), no el saldo de la cuenta paper.
- **Inmutabilidad:** decisiones, evaluaciones de riesgo, eventos de órdenes, ledger, versiones de configuración y cambios
  metodológicos son append-only por trigger (`forbid_mutation`).
- **Idempotencia:** `client_order_id` = hash(decisión, lado); antes de enviar se consulta al broker; locks por `job_runs`.
- **Sin look-ahead:** cierres ≤ día hábil anterior, fundamentales por fecha `filed`, `data_cutoff` + hash del input por corrida.
- **Riesgo:** determinístico, rechazos con código, nunca recorta en silencio; el modelo no puede cambiar límites.
- **Competencia:** N participantes (`ai_agent` con modelo exacto, `human` = “Mi portfolio”, `passive_benchmark` = SPY).
  Significancia: t de Newey-West sobre exceso diario, unilateral, Holm, mínimo 60 días.
- **Brokers intercambiables:** `src/lib/brokers/types.ts` (`BrokerAdapter`). El motor sólo usa la interfaz; el registro
  (`brokers/index.ts`) rechaza cualquier adaptador cuyo `environment` no sea `"paper"`.
- **Fuentes de inteligencia desacopladas:** `src/lib/intelligence/sources/types.ts` (`PriceSource`, `NewsSource`,
  `FundamentalsSource`, `MacroSource`, `ResearchSource`). Registro en `sources/index.ts`; cada corrida guarda
  `data_sources` en su `input_snapshot`.
- **Multiusuario (sólo esquema):** migración `0004` crea `app_users`, `mandates` y columnas opcionales
  (`owner_user_id`, `mandate_id`, `participants.broker`, `broker_account_ref`). NULL = modo actual de un solo usuario.

## 5. Funcionalidades implementadas
- Universo S&P 500 point-in-time (SSGA SPY + 11 Select Sector SPDR → sector GICS; 504/504 mapeados).
- Precios Alpaca (raw incremental + ajustados “all” con refresco semanal), noticias Alpaca, fundamentales SEC XBRL
  point-in-time (TTM, márgenes, valuación), macro FRED opcional, screening por factores, selección de candidatos.
- Agente OpenAI con herramientas de sólo lectura, presupuesto de herramientas y de costo, validación zod; agente MOCK.
- Motor de riesgo (17 códigos de rechazo), órdenes por monto/cantidad, ventas antes que compras, efectivo interno.
- Ejecución paper idempotente, sincronización de fills, slippage, comisión simulada, dividendos pro-rata, conciliación.
- Métricas (alpha de Jensen, beta, vol, Sharpe, IR, TE, MDD, hit rate, turnover, costo IA, neto de costo) con bandera
  de fiabilidad; significancia estadística por participante.
- Dashboard: Competencia (gráfico tipo “Performance” con nombre exacto del modelo vs S&P, rangos 1M/3M/1A/Todo, tabla
  de significancia), Carteras, Inteligencia IA, Transacciones (filtros), Diario de investigación, Experimento, Configuración
  (reglas versionadas, kill switch, participantes, orden manual, rutinas, dry-run, inicio del experimento).
- Auth: enlace mágico Supabase + allowlist `ADMIN_EMAILS` + RLS de sólo lectura.
- Scripts: `db:migrate`, `dry-run`, `demo:seed`.

## 6. Pruebas realizadas
| Prueba | Resultado |
|---|---|
| `npm test` (vitest) | 46/46: riesgo (15), ledger (4), métricas (7), significancia (5), screening (2), calendario (6), brokers (4), fuentes (3) |
| `tsc --noEmit`, `next build` | OK |
| `eslint` | 0 errores, 10 advertencias menores (variables sin uso en firmas de Server Actions) |
| Migraciones en base vacía, dos veces (idempotencia) | OK (0001–0004) |
| RLS con esquema `auth` simulado | admin ve filas; otro usuario 0 filas |
| Dry-run end-to-end local (`npm run dry-run`) | OK: universo real SSGA al 2026-12-08 (504), precios MOCK, 8 decisiones, 8 aprobadas por riesgo, órdenes `dry_run` |
| Endpoints cron | 401 sin token / token inválido; 404 job desconocido; 200 con token |
| Dashboard (Playwright, 7 páginas, datos demo) | 200 y sin errores de consola |
| Datos reales verificados manualmente | SSGA holdings, SEC companyfacts (Apple, JPM, Alphabet point-in-time) |

## 7. Pendientes (por prioridad)
1. **Credenciales reales** (ver README → Puesta en marcha): OpenAI, Alpaca paper (cuenta dedicada, idealmente reseteada),
   Supabase, `SEC_USER_AGENT`, `CRON_SECRET`, `ADMIN_EMAILS`; FRED opcional.
2. Primer dry-run con datos y modelo reales; revisar costo por corrida vs presupuesto (USD 30/mes).
3. Desplegar en Vercel (variables de entorno, cron de `vercel.json`) y fijar la fecha de inicio desde Configuración.
4. Probar el ciclo paper completo un día hábil: prepare → analyze → execute → close → conciliación `ok`.
5. Fuera del MVP (preparado, no implementado): proveedor Anthropic/Claude para participantes, adaptador Interactive Brokers,
   adaptador Rallies MCP, multiusuario/mandatos.

## 8. Errores y limitaciones conocidas
- Integraciones con OpenAI y Alpaca **no ejercitadas contra las APIs reales** (no hay claves en este entorno); se
  implementaron según la documentación oficial verificada el 2026-12-09. Primer uso real: vigilar `error_logs`.
- La primera rutina `prepare` real descarga ~400 días × ~515 símbolos y fundamentales: puede acercarse al límite de 300 s
  de Vercel Hobby. Mitigación: corte por `deadline` + rotación de fundamentales; recomendado correr `npm run dry-run`
  localmente contra la base de producción antes del primer cron.
- Vercel Hobby: cron una vez por día con ±59 min; Pro recomendado para precisión.
- La conciliación asume una cuenta paper **dedicada** compartida por todos los participantes (posiciones agregadas).
- Dividendos repartidos pro-rata por tenencia interna; si la cuenta paper tiene posiciones ajenas al experimento, la
  conciliación mostrará `mismatch`.
- Agregar un broker nuevo exige ampliar los CHECK de `orders.broker` y `participants.broker` en una migración.
- 10 advertencias de lint no bloqueantes.

## 9. Extensiones previstas (cómo hacerlas sin reescribir)
- **Interactive Brokers:** `src/lib/brokers/ibkr-paper.ts` implementando `BrokerAdapter` (cuenta paper de IBKR) →
  agregar `"ibkr_paper"` a `BrokerId` → migración que amplíe los CHECK → registrar en `brokers/index.ts`.
  Debe mapear estados a `OrderStatus`, soportar `client_order_id` (orderRef) para idempotencia y devolver dividendos.
- **Rallies MCP:** adaptador `src/lib/intelligence/sources/rallies.ts` como `ResearchSource` (y/o `NewsSource`) usando un
  cliente MCP en el servidor; registrarlo en `RESEARCH_SOURCES`. Requisitos: ítems fechados (≤ asOf), fuente/URL, y
  pasar por `untrusted()` antes del prompt. Agregar una herramienta de sólo lectura en `agent/tools.ts` si el agente
  debe consultarlo bajo demanda.
- **Multiusuario:** poblar `app_users`/`mandates`, filtrar consultas por `owner_user_id`, mover límites a
  `mandates.risk_overrides` y endurecer RLS por propietario.
- **Otros modelos (Claude):** `participants.provider` ya existe; falta un runner equivalente a `agent/runner.ts`.


## 10. ChatGPT follow-up — V1.1–V1.3 (candidate, not released)

Branch: `chatgpt/v1.1-v1.3`, derived from Claude commit `02387a79bd44b607a82011ae829ab279b914bd2d`. Claude branch unchanged.

- **V1.1:** count actual Responses API input tokens before generation; conservative cache-write cost estimate; persist tool results and reject incomplete/over-budget analyses; disable automatic paid request retries. Isolate real vs MOCK prices and force mock analyses into dry-run. Atomically commit terminal broker state and ledger fill. Revalidate current marks, cash, positions and sector exposure before purchases; defer if quotes older than five minutes. Reserve settled shares before selling and defer while earlier orders remain unresolved. Added pure risk checks and unit tests. CI validates installation, typecheck, tests, lint and build.
- **V1.2:** `npm run preflight` is read-only, requires kill switch, checks configuration, DB/admins, model visibility, dedicated empty paper account and SPY price access. Supabase Auth client initialization is not a real login test. Vercel project `benji-lab` created in team Grego with Vercel Auth protection and `KILL_SWITCH=true`, `ALLOW_MOCKS=false`. An attempted preview was classified as production by Vercel and was cancelled. No active production deployment, no paper trades. A new dedicated Supabase project requires organization selection and any applicable cost confirmation; never reuse an unrelated database.
- **V1.3:** prompt v1.3.0 explicitly challenges investment theses. Optional `AI_COMMITTEE_ENABLED=true` runs a second, fresh-context critical review on weekly/manual analyses using the same model and shared cap. A failed review blocks proposals. Default false; decide configuration before starting the experiment, as changes affect methodology. Rallies REST research is opt-in (`RALLIES_RESEARCH_ENABLED=true`), captures up to five candidate ticker aggregates per day and uses only observations timestamped before the run. This is alternative sentiment data, not fundamental evidence. `RALLIES_BENCHMARK_ENABLED=true` captures external leaderboard payload separately and displays it without claiming matched-period performance. SPY remains the primary benchmark. Neither flags nor the Rallies credentials are enabled in deployment. `npm run rallies:discover` discovers the MCP catalog with approval required, no tool call approvals and no portfolio data. Exact tool allowlist, financial research mapping and normalized benchmark series require real provider responses before activation.

### Release gates
1. Review latest CI for this branch (not the historical Claude run). Resolve any failed checks. No release before green.
2. Create a dedicated Supabase project; apply original migrations, verify RLS and login. Configure server variables in Vercel (not in GitHub or chat); preview first. Use a dedicated Alpaca paper account and a dedicated OpenAI project with a restricted budget; Rallies credentials optional.
3. With kill switch on, execute preflight, then dry-run with real data and model. Reconcile measured usage against OpenAI billing; test tool catalog and real Rallies responses before enabling optional research.
4. Revalidate partial fills, terminal status recovery, concurrent jobs/total budget, corporate actions and execution risk under real paper API responses. Current guard uses Alpaca IEX last trades; prices are not guaranteed fill prices, and it may defer illiquid securities. Do not equate the conservative application estimate with an absolute billing cap.
5. Only after all release gates pass, deploy to production and explicitly start paper experiment. No live trading. V2 Family Lab and V3 Quant Lab are unchanged.



## Neon migration and private dashboard candidate
- New isolated Neon project `benji-lab` (Free, AWS us-east-1, Postgres 18), all four original migrations applied to `migration-validation` and `main`. Verified 29 public tables with RLS, eight non-internal triggers, no experiments or orders. Supabase-specific policies were skipped; access remains server-only, not via Data API.
- Managed Neon Auth: server SDK pinned at 0.8.2, OTP login, verified email plus ADMIN_EMAILS and app_admins checks; public signup disabled. The initial owner was provisioned explicitly. Legacy Supabase callback redirects to login. Cookie signing secret configured in Vercel only. Database owner connection must never reach the browser.
- Preview candidate deliberately disables Vercel cron schedules (preserved in vercel.cron.example.json), keeps KILL_SWITCH=true and ALLOW_MOCKS=false. No paper execution or live trading. Verify OTP delivery, unauthorized access, signout and session persistence before considering a release. Shared SMTP is for initial testing; dedicated mail delivery is a production release gate.
- Vercel preview and production were initially linked to the same empty Neon database; separate preview data before running real experiments. Never run mock seeds against the primary DB.
