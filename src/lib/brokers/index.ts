import "server-only";
import { alpacaPaper } from "./alpaca-paper";
import type { BrokerAdapter, BrokerId } from "./types";

export * from "./types";

/**
 * Registro de brokers disponibles. Para sumar Interactive Brokers: implementar BrokerAdapter en
 * `ibkr-paper.ts` (cuenta paper de IBKR), agregar su id a BrokerId, ampliar el CHECK de orders.broker
 * en una migración y registrarlo aquí. El resto del sistema no cambia.
 */
const REGISTRY: Record<BrokerId, BrokerAdapter> = {
  alpaca_paper: alpacaPaper,
};

/** Broker por defecto del experimento (MVP: un solo broker para todos los participantes). */
export const DEFAULT_BROKER: BrokerId = "alpaca_paper";

export function getBroker(id: BrokerId = DEFAULT_BROKER): BrokerAdapter {
  const b = REGISTRY[id];
  if (!b) throw new Error(`Broker desconocido: ${id}`);
  // Defensa en profundidad: el MVP nunca opera en un entorno real.
  if (b.environment !== "paper") throw new Error(`Broker ${id} no es paper: trading real deshabilitado`);
  return b;
}
