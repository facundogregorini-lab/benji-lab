/** Pure deterministic pre-execution guard. No model, broker or database access. */
export interface ExecutionHolding { symbol: string; value: number; sector: string }
export interface ExecutionLimits { max_position_weight: number; max_sector_weight: number; max_positions: number; cash_buffer: number }
export function executionBuyCheck(input: {
  holdings: ExecutionHolding[];
  symbol: string;
  sector: string;
  cash: number;
  amount: number;
  fee: number;
  limits: ExecutionLimits;
}): string | null {
  const { holdings, symbol, sector, cash, amount, fee, limits } = input;
  if (![cash, amount, fee].every(Number.isFinite) || cash < 0 || amount <= 0 || fee < 0) return "INVALID_EXECUTION_VALUE";
  if (!sector || sector === "Unknown" || holdings.some(h => !h.sector || h.sector === "Unknown" || !Number.isFinite(h.value) || h.value < 0)) return "UNKNOWN_EXECUTION_EXPOSURE";
  const total = cash + holdings.reduce((s, h) => s + h.value, 0) - fee;
  if (!(total > 0)) return "INVALID_EXECUTION_EQUITY";
  if (amount + fee > cash * (1 - limits.cash_buffer) + 1e-6) return "INSUFFICIENT_CASH_AT_EXECUTION";
  const byAsset = new Map<string, number>();
  const bySector = new Map<string, number>();
  for (const h of holdings) {
    if (h.value <= 0) continue;
    byAsset.set(h.symbol, (byAsset.get(h.symbol) ?? 0) + h.value);
    bySector.set(h.sector, (bySector.get(h.sector) ?? 0) + h.value);
  }
  byAsset.set(symbol, (byAsset.get(symbol) ?? 0) + amount);
  bySector.set(sector, (bySector.get(sector) ?? 0) + amount);
  if (byAsset.size > limits.max_positions) return "MAX_POSITIONS_AT_EXECUTION";
  if ([...byAsset.values()].some(v => v / total > limits.max_position_weight + 1e-9)) return "MAX_POSITION_WEIGHT_AT_EXECUTION";
  if ([...bySector.values()].some(v => v / total > limits.max_sector_weight + 1e-9)) return "MAX_SECTOR_WEIGHT_AT_EXECUTION";
  return null;
}

export function isFreshExecutionPrice(price: number | undefined, timestamp: string | undefined, now: number, maxAgeMs = 5 * 60_000) {
  if (price == null || !Number.isFinite(price) || price <= 0 || !timestamp) return false;
  const age = now - Date.parse(timestamp);
  return Number.isFinite(age) && age >= 0 && age <= maxAgeMs;
}
