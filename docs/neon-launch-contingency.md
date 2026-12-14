# Contingencia Neon: bloqueo de producción
Fecha de revisión: 2026-12-14. Estado: PREPARACIÓN; no autorizada la activación de Launch ni cambios de facturación.

## Disparador
- Consultar solamente la API de control GET /api/v2/projects/{id}, estados de endpoints y logs existentes de Vercel. No efectuar SQL exploratorio, consultas de prueba repetitivas ni exportaciones en Free.
- El contador por sí solo, un compute idle, un fallo aislado, un 403 de un endpoint de historial reservado a planes pagos o la ausencia de logs NO prueban un bloqueo. Confirmar evidencia explícita del proveedor (cuota / compute deshabilitado) o fallos operativos correlacionados que identifiquen suspensión por cuota; distinguir autenticación, incidentes de proveedor, errores de IA y red.
- Avisar a Facu con evidencia, fecha, último consumo y estado operativo. No activar planes pagos automáticamente. Si no hay bloqueo confirmado, mantener Free y el migrador desactivado. Si la cuota se renueva normalmente, cancelar la contingencia de pago.

## Antes de una ventana Launch
- Confirmar por Marketplace/soporte que se permite el downgrade inmediato, que reinicia la asignación Free, cómo se factura el uso durante la ventana y si la regla de facturas inferiores a USD 0,50 aplica en esta instalación. No tratar estas condiciones como garantizadas.
- Verificar el plan y los recursos de toda la instalación org-sparkling-frog-32346659; incluye benji-lab, benji-research y neon-aureolin-zebra. No modificar otros proyectos ni aumentar autoscaling. Revisar cargos acumulados, egress, almacenamiento, retención, Auth, Vercel compute y costos de terceros.
- Preparar/revisar un migrador específico para Launch con datos sintéticos en un entorno no productivo: ventana de expiración absoluta, plan Launch comprobado, límites de bytes y de tiempo globales, lotes reanudables, idempotencia, bloqueo de concurrencia, SHA-256 y verificación de manifiestos. El migrador actual está diseñado para Free (20 bloques, 10 MB estimados, un lote por día); NO sirve para completar la copia durante una ventana breve. No anular sus controles ni activar BENJI_RESEARCH_MIGRATION_ENABLED como sustituto.
- Confirmar presupuesto y operador disponible para cerrar la ventana. Objetivo 2 horas; revisar a los 90 minutos, detener migración y regresar a Free antes de 3 horas salvo nueva aprobación. El límite de la aplicación no garantiza el downgrade del proveedor.
- Requerir aprobación explícita de Facu para cambiar a Launch, con costo máximo aceptado y condiciones verificadas.

## Ejecución autorizada (solo después del disparador y aprobación)
1. Registrar counters, período, endpoints, plan, límites, estado y hora UTC de inicio. Cambiar desde Vercel Storage > base > Settings > Change Configuration. Confirmar Launch efectivo y recuperación de producción; preservar DATABASE_URL, Auth y la prioridad de los agentes.
2. Copiar únicamente los históricos de investigación a benji-research (12 datasets, inventario previo de 3.013 bloques, 7.900.953 observaciones; reconciliar inventario después de recuperar acceso). Copiar también los registros de entrenamiento necesarios con dependencias y controles de integridad; no trasladar órdenes ni credenciales. No borrar ni modificar originales. Usar lotes acotados y detenerlos ante fallo de verificación o de presupuesto.
3. Validar destino, cobertura, conteos, fuente, fechas y hashes; probar lectores históricos explícitos de Research, sin fallback a Production. No activar nuevos backtests, DuckDB/Qlib ni cargas adicionales durante la ventana. Si falta tiempo, preservar avance verificado y cerrar la ventana aun cuando la copia sea parcial.
4. Detener el migrador. Verificar que los proyectos respeten requisitos de downgrade y volver a Free por la interfaz Marketplace. Confirmar plan y contadores renovados mediante API y funcionamiento operativo a través de ejecuciones normales. Si downgrade falla, avisar inmediatamente y gestionar cierre con soporte; no extender trabajos opcionales.
5. Mantener originales hasta aprobación separada de cualquier eliminación. Registrar costo real, duración, manifiestos y estado de migración. Identificar intervalos de falta de operaciones como tales; no rellenar retrospectivamente evidencia prospectiva.

## Seguimiento
- API de control, sin SQL exploratorio: registrar consumo diario por proyecto, período y delta solamente dentro del mismo ciclo. Alertar ante aceleración, cambios de cuota o errores atribuibles al proveedor. Objetivo de producción 100 MB/día promedio, 3 GB/mes, no demostrado todavía.
- Si el nuevo período empieza antes del bloqueo, preservar Free, medir consumo y reevaluar migración acotada. La ventana paga no es necesaria por defecto.

## Fuentes
- https://neon.com/docs/introduction/plans
- https://neon.com/docs/guides/consumption-limits
- https://neon.com/docs/guides/vercel-managed-integration
- https://vercel.com/docs/integrations/create-integration/billing
