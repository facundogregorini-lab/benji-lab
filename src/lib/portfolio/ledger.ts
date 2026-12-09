/**
 * Contabilidad interna: la fuente de verdad del capital experimental (USD 10.000).
 * Método de costo promedio ponderado. Puro y determinístico.
 */

export interface LedgerEntry {
  entry_type: "deposit" | "buy" | "sell" | "dividend" | "fee" | "adjustment";
  symbol: string | null;
  qty: number | null;
  price: number | null;
  amount: number; // variación de efectivo
  occurred_at: string;
}

export interface PositionState {
  symbol: string;
  qty: number;
  costBasis: number;
  avgPrice: number;
  realizedPl: number;
  dividends: number;
  firstBuyAt: string | null;
}

export interface BookState {
  cash: number;
  deposits: number;
  positions: Map<string, PositionState>;
  realizedPl: number;
  dividends: number;
  fees: number;
}

const EPS = 1e-9;

export function replayLedger(entries: LedgerEntry[]): BookState {
  const book: BookState = { cash: 0, deposits: 0, positions: new Map(), realizedPl: 0, dividends: 0, fees: 0 };
  const sorted = [...entries].sort((a, b) => (a.occurred_at < b.occurred_at ? -1 : a.occurred_at > b.occurred_at ? 1 : 0));
  for (const e of sorted) {
    book.cash += e.amount;
    switch (e.entry_type) {
      case "deposit":
        book.deposits += e.amount;
        break;
      case "buy": {
        const s = e.symbol!;
        const q = Math.abs(e.qty ?? 0);
        const p = book.positions.get(s) ?? { symbol: s, qty: 0, costBasis: 0, avgPrice: 0, realizedPl: 0, dividends: 0, firstBuyAt: null };
        p.qty += q;
        p.costBasis += -e.amount; // monto pagado (incluye comisión simulada)
        p.avgPrice = p.qty > EPS ? p.costBasis / p.qty : 0;
        p.firstBuyAt ??= e.occurred_at;
        book.positions.set(s, p);
        break;
      }
      case "sell": {
        const s = e.symbol!;
        const q = Math.abs(e.qty ?? 0);
        const p = book.positions.get(s);
        if (!p || p.qty + EPS < q) throw new Error(`Ledger inconsistente: venta de ${q} ${s} sin posición suficiente`);
        const costOut = p.avgPrice * q;
        const pl = e.amount - costOut; // ingreso neto − costo
        p.qty -= q;
        p.costBasis -= costOut;
        p.realizedPl += pl;
        book.realizedPl += pl;
        if (p.qty <= 1e-7) {
          p.qty = 0;
          p.costBasis = 0;
          p.avgPrice = 0;
          p.firstBuyAt = null;
        }
        break;
      }
      case "dividend": {
        book.dividends += e.amount;
        const p = e.symbol ? book.positions.get(e.symbol) : undefined;
        if (p) p.dividends += e.amount;
        break;
      }
      case "fee":
        book.fees += -e.amount;
        break;
      case "adjustment":
        break;
    }
    if (book.cash < -1e-6) throw new Error(`Ledger inconsistente: efectivo negativo (${book.cash.toFixed(6)}) en ${e.occurred_at}`);
  }
  for (const [s, p] of book.positions) if (p.qty === 0 && p.realizedPl === 0 && p.dividends === 0) book.positions.delete(s);
  return book;
}

export interface Valued {
  totalValue: number;
  positionsValue: number;
  unrealizedPl: number;
  rows: { symbol: string; qty: number; avgPrice: number; price: number; value: number; weight: number; unrealizedPl: number; unrealizedPct: number }[];
}

export function valueBook(book: BookState, prices: Map<string, number>): Valued {
  const open = [...book.positions.values()].filter((p) => p.qty > 0);
  let positionsValue = 0;
  let unrealized = 0;
  const pre = open.map((p) => {
    const price = prices.get(p.symbol);
    if (price == null) throw new Error(`Falta precio para valuar ${p.symbol}`);
    const value = p.qty * price;
    positionsValue += value;
    unrealized += value - p.costBasis;
    return { p, price, value };
  });
  const total = book.cash + positionsValue;
  return {
    totalValue: total,
    positionsValue,
    unrealizedPl: unrealized,
    rows: pre.map(({ p, price, value }) => ({
      symbol: p.symbol,
      qty: p.qty,
      avgPrice: p.avgPrice,
      price,
      value,
      weight: total > 0 ? value / total : 0,
      unrealizedPl: value - p.costBasis,
      unrealizedPct: p.costBasis > 0 ? value / p.costBasis - 1 : 0,
    })),
  };
}
