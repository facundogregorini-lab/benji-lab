# AI Alpha Lab — MVP v1

Laboratorio privado para medir si modelos de IA de frontera (p. ej. **GPT-6.2 Astra**) le ganan al **S&P 500**
invirtiendo USD 10.000 virtuales con datos reales y ejecución en **Alpaca paper trading**. Podés sumar más modelos y
tu propia cartera manual; el dashboard compara a todos contra el S&P y calcula si la diferencia es estadísticamente
significativa. Ver [EXPERIMENT_PROTOCOL.md](./EXPERIMENT_PROTOCOL.md).

## Stack
Next.js 16 (App Router, TypeScript, Tailwind 4) · Recharts · Supabase (Postgres, Auth, RLS) · Vercel Cron ·
OpenAI Responses API · Alpaca Paper Trading + Market Data · SEC EDGAR · FRED (opcional).

## Módulos
| Módulo | Código |
|---|---|
| A. Inteligencia de mercado (universo, precios, fundamentales point-in-time, noticias, macro, screening) | `src/lib/intelligence`, `src/lib/integrations` |
| B. Agente IA (herramientas de sólo lectura, salida JSON Schema estricta, control de costo) | `src/lib/agent` |
| C. Motor de riesgo determinístico | `src/lib/risk` |
| D. Ejecución paper idempotente + conciliación + libro interno | `src/lib/execution`, `src/lib/portfolio` |
| E. Métricas y significancia | `src/lib/metrics` |
| F. Registro del experimento (append-only) | `supabase/migrations` |
| Competencia multi-participante y cartera manual | `src/lib/experiment/lifecycle.ts`, `src/lib/portfolio/manual.ts` |
| Adaptadores de broker (Alpaca paper; IBKR a futuro) | `src/lib/brokers` |
| Fuentes de inteligencia intercambiables (Rallies MCP a futuro) | `src/lib/intelligence/sources` |

## Puesta en marcha
1. Crear un proyecto en Supabase y completar `.env.local` a partir de `.env.example`.
2. `npm install`
3. `npm run db:migrate` (aplica `supabase/migrations/*.sql`).
4. Registrar tu correo como administrador (RLS): `insert into app_admins (email) values ('tu-correo@ejemplo.com');`
   y agregarlo también a `ADMIN_EMAILS`. En Supabase Auth, habilitar el login por correo y agregar
   `https://TU-APP/auth/callback` a las Redirect URLs.
5. `npm run dry-run` → primer análisis en modo dry-run (no envía órdenes).
6. `npm run dev` y entrar a `/settings` para revisar reglas, agregar participantes e **iniciar** el experimento.

### Sin credenciales (sólo desarrollo)
Con `ALLOW_MOCKS=true` el dry-run usa precios sintéticos y un agente de reglas, todo marcado **MOCK**.
`DATABASE_URL=…/base_vacia npm run demo:seed` llena una base aparte con historia sintética para ver el dashboard.

## Rutinas (Vercel Cron, horarios en UTC, lunes a viernes)
| Rutina | UTC | Qué hace |
|---|---|---|
| `prepare` | 11:00 | Universo, precios, fundamentales SEC, noticias, macro |
| `analyze` | 12:00 | Análisis de cada modelo → decisiones → motor de riesgo → órdenes pendientes |
| `monthly` | 12:30 | Informe del mes anterior (sólo el primer día hábil) |
| `execute` | 15:00 y 17:00 | Envía órdenes a Alpaca paper dentro de la ventana 9:35 ET – cierre −10 min |
| `close` | 22:00 | Sincroniza fills y dividendos, snapshots, benchmark, conciliación |

Cada rutina valida el calendario NYSE en hora de Nueva York (funciona igual con horario de verano), tiene bloqueo
anti-duplicados y se protege con `Authorization: Bearer CRON_SECRET`. En el plan Hobby de Vercel los cron corren una
vez por día con ±59 min de precisión; Pro da precisión al minuto.

## Seguridad
- Claves sólo en el servidor (`server-only`); nunca se exponen al navegador.
- Login por enlace mágico + allowlist `ADMIN_EMAILS`; RLS en todas las tablas (lectura sólo para `app_admins`).
- La URL de trading está fijada a `paper-api.alpaca.markets` y se valida en cada llamada. No hay modo real.
- Kill switch (Configuración o `KILL_SWITCH=true`), modo dry-run, presupuesto de IA, límites por acción en la UI,
  reintentos con backoff, filtro de prompt-injection en noticias.

## Scripts
`npm run dev` · `npm run build` · `npm test` · `npm run typecheck` · `npm run lint` · `npm run db:migrate` ·
`npm run dry-run` · `npm run demo:seed`

## Estado del desarrollo
Ver [HANDOFF.md](./HANDOFF.md): decisiones, pruebas, pendientes, errores conocidos y cómo extender.

## Pendiente / fuera de alcance del MVP
- Participantes de otros proveedores (p. ej. Claude/Anthropic): el esquema los admite (`participants.provider`),
  pero hoy sólo está implementado el proveedor OpenAI.
- Interactive Brokers, Rallies MCP y multiusuario/mandatos: preparados (interfaces y esquema), no implementados.
