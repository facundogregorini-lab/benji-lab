# Protocolo del experimento — AI Alpha Lab (MVP v1)

## Pregunta
¿Puede un modelo de IA de frontera, tomando sus propias decisiones de inversión, superar al S&P 500 de forma
**estadísticamente significativa**, neto del costo de usar la IA?

## Diseño
| Elemento | Regla |
|---|---|
| Capital | USD 10.000 virtuales por participante, depositados el día de inicio (o el día en que se suma un participante) |
| Participantes | Uno o más modelos de IA (ID exacto del modelo, p. ej. `gpt-6.2-astra`), opcionalmente “Mi portfolio” (manual) |
| Control | SPY pasivo, retorno total (dividendos reinvertidos), mismo capital y mismo día de inicio |
| Universo | Componentes del S&P 500 vigentes en cada fecha (SSGA SPY + Select Sector SPDR para el sector GICS). Las altas/bajas se registran; nunca se usa la composición actual hacia atrás |
| Instrumentos | Sólo acciones al contado, fraccionarias permitidas, caja permitida. Sin apalancamiento, cortos ni derivados |
| Ejecución | Alpaca **paper** (`https://paper-api.alpaca.markets`), órdenes de mercado `day`. No existe camino a trading real |
| Cadencia | Análisis diario antes de la apertura; rebalanceo semanal (primer día hábil de la semana); decisiones extraordinarias fuera de ese día sólo con justificación explícita y un límite de turnover menor |
| Calendario | NYSE, horario de Nueva York (feriados y cierres anticipados desde Alpaca `/v2/calendar`, con reglas de respaldo) |

## Límites de riesgo (el modelo no puede cambiarlos)
20 % máximo por activo · 40 % por sector · 15 posiciones · turnover máximo 50 % por rebalanceo, 15 % por decisión
extraordinaria, 100 % en 30 días · orden mínima USD 5 · presupuesto IA USD 30/mes (corte duro) y USD 2,50 por corrida.
El motor de riesgo es determinístico: aprueba o rechaza cada propuesta con un código (`MAX_SECTOR_WEIGHT`, etc.).
Nada se recorta en silencio. “Mi portfolio” pasa por el mismo motor; la única diferencia es que no está atado a la cadencia semanal.

## Información disponible para el modelo (sin look-ahead)
- Precios: sólo cierres hasta el día hábil anterior (`data_cutoff` guardado en cada corrida).
- Fundamentales SEC XBRL: sólo hechos con fecha de presentación (`filed`) ≤ fecha de corte; TTM reconstruido en el tiempo.
- Noticias: sólo publicadas antes de la corrida, tratadas como texto no confiable (filtro de prompt-injection).
- Se guarda una copia y un hash del input completo de cada corrida.

## Qué se guarda (y qué no)
Se guarda la salida estructurada (JSON Schema estricto): resumen de mercado, hipótesis, decisiones con tesis,
incertidumbre, riesgos, horizonte, condiciones de invalidación, fuentes y revisiones de tesis previas.
**No** se solicita ni almacena razonamiento privado del modelo (chain-of-thought).

## Integridad
- Decisiones, evaluaciones de riesgo, eventos de órdenes, libro contable, versiones de configuración y cambios
  metodológicos son **append-only** (triggers en la base impiden UPDATE/DELETE).
- Órdenes idempotentes (`client_order_id` determinístico) y conciliación diaria libro interno vs. Alpaca.
- El libro interno (10k por participante) es la fuente de verdad, no el saldo de la cuenta paper.
- Todo cambio de modelo, prompt, reglas o participantes queda en el registro metodológico con fecha y autor.
- Los datos simulados (MOCK) se marcan en cada fila y nunca se mezclan con resultados reales.

## Métricas
Retorno acumulado y exceso vs. SPY, alpha de Jensen (con error estándar), beta, volatilidad, Sharpe, information ratio,
tracking error, máximo drawdown, tasa de acierto de decisiones vs. SPY, turnover y costo de IA (retorno neto de costo).
Con menos de 60 observaciones se marcan como “datos insuficientes”; entre 60 y 252, “preliminar”.

## Criterio de significancia
- Hipótesis: H0 exceso diario medio ≤ 0; H1 > 0 (test unilateral).
- Estadístico t con error estándar Newey-West (HAC) sobre el exceso diario vs. SPY.
- Corrección de Holm por la cantidad de participantes comparados.
- Se declara “le gana al S&P” sólo si n ≥ 60 días, el exceso medio es positivo y p ajustado < 0,05.
- Se informa una estimación de días necesarios si el efecto observado se mantuviera. Un exceso positivo sin
  significancia se presenta como “sin evidencia suficiente”, nunca como victoria.

## Limitaciones conocidas
Paper trading no refleja impacto de mercado; los fills de Alpaca paper son simulados. Datos gratuitos con demoras.
El horizonte necesario para significancia suele ser de varios años. Los participantes que se suman tarde se comparan
contra el S&P sólo en su propia ventana.
