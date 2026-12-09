# AI Alpha Lab — Plan de implementación (MVP v1)

## 0. Verificación previa de APIs (9-dic-2026)

| Integración | Verificado en documentación oficial | Notas |
|---|---|---|
| OpenAI | `gpt-6.2-astra` existe (developers.openai.com/api/docs/models). Responses API, function calling y structured outputs soportados. `reasoning.effort`: low · medium · high · xhigh · max (`none` rechazado). Precio estándar ≤272K: USD 8,00 input / 0,40 cached / 40,00 output por 1M tokens. | El modelo se configura con `OPENAI_MODEL`; al iniciar cada análisis se consulta `GET /v1/models/{id}` para confirmar disponibilidad en la cuenta. `temperature`/`top_p` no soportados → no se envían. |
| Alpaca | Trading paper: `https://paper-api.alpaca.markets`. Datos: `https://data.alpaca.markets`. Headers `APCA-API-KEY-ID` / `APCA-API-SECRET-KEY`. `POST /v2/orders` (`notional` sólo market+day; `qty` fraccional sólo market+day; `client_order_id` ≤128). `GET /v2/stocks/bars` multi-símbolo (limit ≤10000, `adjustment`, `feed`, `page_token`). `GET /v1beta1/news`. | Plan gratuito: SIP histórico con retraso de 15 min, tiempo real sólo IEX. La URL de trading está **hardcodeada** a paper; no hay variable que la cambie. |
| SEC EDGAR | `data.sec.gov/api/xbrl/companyfacts/CIK##########.json`, `submissions`, `frames`; `www.sec.gov/files/company_tickers.json`. Máx. 10 req/s; User-Agent declarado obligatorio. | Cliente limitado a 8 req/s. |
| Universo S&P 500 | Archivo diario oficial de holdings de SPY (State Street) + 11 ETFs Select Sector SPDR para el sector GICS. Cruce verificado: 504/504 tickers con sector. | Snapshot fechado y versionado (sin survivorship bias en un experimento prospectivo). |
| Vercel Cron | Horario siempre UTC; header `Authorization: Bearer $CRON_SECRET`; Hobby: 1 ejecución/día por cron, precisión ±59 min; Pro: por minuto. Sin reintentos; entrega "best effort" (puede duplicarse). `maxDuration` Hobby 300 s. | Diseño: varios crons diarios, cada handler verifica calendario NY + idempotencia. |

## 1. Arquitectura

```
Vercel Cron ──► /api/cron/{routine} ──► Job lock (job_runs, idempotente)
                                         │
  A. Market Intelligence ── Alpaca bars/news · EDGAR · SSGA · (FRED opcional)
        │ caché en Postgres + screening determinístico (candidatos)
  B. AI Agent ── OpenAI Responses API + tools de sólo lectura + JSON Schema estricto
        │ propuestas (inmutables)
  C. Risk Engine ── determinístico, límites versionados, kill switch
        │ aprobadas / rechazadas (registradas)
  D. Execution ── Alpaca paper, client_order_id determinístico, conciliación
        │ fills
  E. Portfolio & Benchmark ── ledger interno (USD 10.000), SPY total return, métricas
  F. Experiment Log ── runs, inputs (hash), tokens, costos, cambios de metodología
```

Separación estricta: el agente **no tiene** herramientas de escritura. Sólo devuelve JSON; el motor de riesgo decide; el motor de ejecución opera.

## 2. Pasos

1. Proyecto Next.js 16 + Tailwind 4 + componentes estilo shadcn/ui + Recharts.
2. Esquema SQL (`supabase/migrations`) con tablas append-only, triggers de inmutabilidad y RLS.
3. Integraciones con reintentos, rate limit y caché.
4. Motores A–F con pruebas unitarias (riesgo, métricas, calendario, idempotencia, fundamentals, schema).
5. Dashboard: Overview, Portfolio, AI Intelligence, Transactions, Research Journal, Experiment, Settings.
6. Rutinas: pre-apertura, intradía, post-cierre, semanal, mensual.
7. Documentación (README, EXPERIMENT_PROTOCOL.md, .env.example) y script de primer análisis dry-run.

## 3. Decisiones de diseño relevantes

- **Base de datos**: acceso servidor con el driver `postgres` vía `DATABASE_URL` (transacciones reales para ledger e idempotencia). Supabase Auth sólo para login; RLS como defensa en profundidad.
- **Capital**: contabilidad interna estricta de USD 10.000 (ledger). La cuenta paper de Alpaca puede tener más saldo; el motor nunca usa más que el efectivo interno.
- **Benchmark**: cartera de control virtual en SPY con rendimiento total (barras ajustadas por dividendos), mismo capital y mismo día de inicio.
- **Costo del modelo**: con precios de `gpt-6.2-astra`, el presupuesto se controla con un guard previo a cada llamada y un límite mensual estricto.
- **Mocks**: sólo con `ALLOW_MOCKS=true`, marcados `is_mock` en la base y con badge "MOCK" en la UI; excluidos de métricas oficiales.
