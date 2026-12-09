/**
 * Extracción point-in-time de fundamentales desde SEC companyfacts (XBRL).
 * Reglas:
 *  - Sólo se usan hechos con `filed` <= asOf (evita look-ahead bias).
 *  - Ante re-expresiones del mismo período se usa la última presentación disponible a asOf.
 *  - Ningún dato faltante se estima ni se completa: queda en null y se lista en `missing`.
 */

export interface Fact {
  start?: string;
  end: string;
  val: number;
  accn: string;
  fy?: number | null;
  fp?: string | null;
  form: string;
  filed: string;
  frame?: string;
}

export interface CompanyFacts {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { label?: string; units: Record<string, Fact[]> }>>;
}

export interface Sourced {
  value: number;
  end: string;
  filed: string;
  concept: string;
  start?: string;
  method?: string;
}

const FLOW = {
  revenue: [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
    "SalesRevenueNet",
    "RevenuesNetOfInterestExpense",
  ],
  grossProfit: ["GrossProfit"],
  operatingIncome: ["OperatingIncomeLoss"],
  netIncome: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  operatingCashFlow: [
    "NetCashProvidedByUsedInOperatingActivities",
    "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
  ],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  interestExpense: ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt"],
  dividendsPaid: ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends"],
  buybacks: ["PaymentsForRepurchaseOfCommonStock"],
} as const;

const FLOW_PER_SHARE = {
  epsDiluted: ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted"],
} as const;

const INSTANT = {
  cash: [
    "CashAndCashEquivalentsAtCarryingValue",
    "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
    "Cash",
  ],
  longTermDebtNoncurrent: ["LongTermDebtNoncurrent", "LongTermDebt"],
  debtCurrent: ["LongTermDebtCurrent", "DebtCurrent"],
  shortTermBorrowings: ["ShortTermBorrowings", "CommercialPaper"],
  equity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  assets: ["Assets"],
  liabilities: ["Liabilities"],
} as const;

export const durationDays = (f: Fact) =>
  f.start ? Math.round((Date.parse(f.end) - Date.parse(f.start)) / 86_400_000) : 0;

const isAnnual = (f: Fact) => {
  const d = durationDays(f);
  return d >= 350 && d <= 380;
};
const isQuarter = (f: Fact) => {
  const d = durationDays(f);
  return d >= 80 && d <= 100;
};

/** Filtra por fecha de presentación y deduplica por período (última presentación a asOf). */
export function pointInTime(facts: Fact[], asOf: string): Fact[] {
  const byKey = new Map<string, Fact>();
  for (const f of facts) {
    if (f.filed > asOf || !Number.isFinite(f.val)) continue;
    const key = `${f.start ?? ""}|${f.end}`;
    const prev = byKey.get(key);
    if (!prev || f.filed > prev.filed) byKey.set(key, f);
  }
  return [...byKey.values()].sort((a, b) => (a.end === b.end ? durationDays(a) - durationDays(b) : a.end < b.end ? -1 : 1));
}

/** Elige, entre conceptos alternativos, el que tiene el dato más reciente (empresas cambian de tag). */
export function pickConcept(
  cf: CompanyFacts,
  concepts: readonly string[],
  unit: string,
  asOf: string,
  taxonomy = "us-gaap",
): { concept: string; facts: Fact[] } | null {
  const found: { concept: string; facts: Fact[]; latest: string }[] = [];
  for (const c of concepts) {
    const raw = cf.facts?.[taxonomy]?.[c]?.units?.[unit];
    if (!raw?.length) continue;
    const facts = pointInTime(raw, asOf);
    if (!facts.length) continue;
    found.push({ concept: c, facts, latest: facts[facts.length - 1].end });
  }
  if (!found.length) return null;
  const best = found.reduce((b, x) => (x.latest > b.latest ? x : b));
  // Completar períodos ausentes con conceptos alternativos (p.ej. el FY anterior a un cambio de tag).
  const keys = new Set(best.facts.map((f) => `${f.start ?? ""}|${f.end}`));
  const merged = [...best.facts];
  for (const other of found) {
    if (other === best) continue;
    for (const f of other.facts) {
      const k = `${f.start ?? ""}|${f.end}`;
      if (!keys.has(k)) {
        keys.add(k);
        merged.push(f);
      }
    }
  }
  merged.sort((a, b) => (a.end === b.end ? durationDays(a) - durationDays(b) : a.end < b.end ? -1 : 1));
  return { concept: best.concept, facts: merged };
}

function nearEnd(facts: Fact[], target: string, toleranceDays = 20): Fact[] {
  const t = Date.parse(target);
  return facts.filter((f) => Math.abs(Date.parse(f.end) - t) <= toleranceDays * 86_400_000);
}

function shiftYear(date: string, years: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

/**
 * Últimos doce meses (TTM) a la fecha de cierre `endAt` (o la más reciente disponible):
 *  - Si existe un hecho anual que termina en esa fecha → ese valor.
 *  - Si no: FY anterior + YTD actual − YTD del año previo (misma duración).
 */
export function ttmAt(facts: Fact[], endAt?: string): { value: number; end: string; filed: string; method: string } | null {
  if (!facts.length) return null;
  const end = endAt ?? facts.reduce((m, f) => (f.end > m ? f.end : m), facts[0].end);
  const atEnd = facts.filter((f) => f.end === end && f.start);
  const annual = atEnd.find(isAnnual);
  if (annual) return { value: annual.val, end, filed: annual.filed, method: "annual" };
  const ytd = atEnd.filter((f) => durationDays(f) < 350).sort((a, b) => durationDays(b) - durationDays(a))[0];
  if (!ytd) return null;
  const priorYtd = nearEnd(facts, shiftYear(end, -1)).find(
    (f) => f.start && Math.abs(durationDays(f) - durationDays(ytd)) <= 10,
  );
  const priorFy = facts
    .filter((f) => isAnnual(f) && f.end < end && f.end >= shiftYear(end, -1))
    .sort((a, b) => (a.end < b.end ? 1 : -1))[0];
  if (!priorYtd || !priorFy) return null;
  // El FY previo debe terminar entre el YTD previo y el actual.
  if (!(priorFy.end >= priorYtd.end)) return null;
  const filed = [ytd.filed, priorYtd.filed, priorFy.filed].sort().at(-1)!;
  return { value: priorFy.val + ytd.val - priorYtd.val, end, filed, method: "fy+ytd-prior_ytd" };
}

function latestInstant(facts: Fact[]): Sourced | null {
  const inst = facts.filter((f) => !f.start || durationDays(f) === 0);
  const last = inst.at(-1) ?? facts.at(-1);
  return last ? { value: last.val, end: last.end, filed: last.filed, concept: "" } : null;
}

function series(facts: Fact[], pred: (f: Fact) => boolean, n: number) {
  return facts
    .filter(pred)
    .slice(-n)
    .map((f) => ({ start: f.start, end: f.end, value: f.val, filed: f.filed, fy: f.fy ?? null, fp: f.fp ?? null }));
}

function sharesOutstanding(cf: CompanyFacts, asOf: string): Sourced | null {
  const raw = cf.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares;
  if (raw?.length) {
    const valid = raw.filter((f) => f.filed <= asOf);
    if (valid.length) {
      // Último formulario: puede listar varias clases (mismo accn) → se suman.
      const latestFiled = valid.reduce((m, f) => (f.filed > m ? f.filed : m), valid[0].filed);
      const latest = valid.filter((f) => f.filed === latestFiled);
      const accn = latest[0].accn;
      const sameForm = latest.filter((f) => f.accn === accn);
      const end = sameForm.reduce((m, f) => (f.end > m ? f.end : m), sameForm[0].end);
      const total = sameForm.filter((f) => f.end === end).reduce((s, f) => s + f.val, 0);
      return { value: total, end, filed: latestFiled, concept: "dei:EntityCommonStockSharesOutstanding" };
    }
  }
  const alt = pickConcept(cf, ["WeightedAverageNumberOfDilutedSharesOutstanding"], "shares", asOf);
  const last = alt?.facts.filter(isQuarter).at(-1) ?? alt?.facts.at(-1);
  return last
    ? { value: last.val, end: last.end, filed: last.filed, concept: "us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding" }
    : null;
}

export interface FundamentalsData {
  entityName: string;
  cik: string;
  asOf: string;
  latestFiled: string | null;
  latestPeriodEnd: string | null;
  ttm: Record<string, Sourced | null>;
  ttmPriorYear: Record<string, Sourced | null>;
  balance: Record<string, Sourced | null>;
  derived: {
    totalDebt: number | null;
    freeCashFlowTtm: number | null;
    grossMargin: number | null;
    operatingMargin: number | null;
    netMargin: number | null;
    fcfMargin: number | null;
    roe: number | null;
    debtToEquity: number | null;
    revenueGrowthYoY: number | null;
    netIncomeGrowthYoY: number | null;
    epsGrowthYoY: number | null;
    interestCoverage: number | null;
  };
  annual: Record<string, ReturnType<typeof series>>;
  quarterly: Record<string, ReturnType<typeof series>>;
  missing: string[];
}

const ratio = (a: number | null | undefined, b: number | null | undefined) =>
  a == null || b == null || b === 0 ? null : a / b;
const growth = (cur: number | null | undefined, prev: number | null | undefined) =>
  cur == null || prev == null || prev <= 0 ? null : cur / prev - 1;

export function extractFundamentals(cf: CompanyFacts, asOf: string): FundamentalsData {
  const ttm: Record<string, Sourced | null> = {};
  const ttmPrior: Record<string, Sourced | null> = {};
  const annual: FundamentalsData["annual"] = {};
  const quarterly: FundamentalsData["quarterly"] = {};
  const missing: string[] = [];
  let latestFiled: string | null = null;
  let latestEnd: string | null = null;
  const track = (s: { filed: string; end: string } | null) => {
    if (!s) return;
    if (!latestFiled || s.filed > latestFiled) latestFiled = s.filed;
    if (!latestEnd || s.end > latestEnd) latestEnd = s.end;
  };

  const flows: [string, readonly string[], string][] = [
    ...Object.entries(FLOW).map(([k, v]) => [k, v, "USD"] as [string, readonly string[], string]),
    ...Object.entries(FLOW_PER_SHARE).map(([k, v]) => [k, v, "USD/shares"] as [string, readonly string[], string]),
  ];
  for (const [key, concepts, unit] of flows) {
    const picked = pickConcept(cf, concepts, unit, asOf);
    if (!picked) {
      ttm[key] = null;
      ttmPrior[key] = null;
      missing.push(key);
      continue;
    }
    const t = ttmAt(picked.facts);
    ttm[key] = t ? { ...t, concept: picked.concept } : null;
    if (!t) missing.push(`${key}.ttm`);
    track(t);
    if (t) {
      const priorEnd = nearEnd(picked.facts, shiftYear(t.end, -1), 20).map((f) => f.end).sort().at(-1);
      const tp = priorEnd ? ttmAt(picked.facts, priorEnd) : null;
      ttmPrior[key] = tp ? { ...tp, concept: picked.concept } : null;
    } else ttmPrior[key] = null;
    annual[key] = series(picked.facts, isAnnual, 5);
    quarterly[key] = series(picked.facts, isQuarter, 8);
  }

  const balance: Record<string, Sourced | null> = {};
  for (const [key, concepts] of Object.entries(INSTANT)) {
    const picked = pickConcept(cf, concepts, "USD", asOf);
    const li = picked ? latestInstant(picked.facts) : null;
    balance[key] = li ? { ...li, concept: picked!.concept } : null;
    if (!li) missing.push(key);
    track(li);
  }
  balance.sharesOutstanding = sharesOutstanding(cf, asOf);
  if (!balance.sharesOutstanding) missing.push("sharesOutstanding");

  const v = (s: Sourced | null | undefined) => (s ? s.value : null);
  const debtParts = [balance.longTermDebtNoncurrent, balance.debtCurrent, balance.shortTermBorrowings].filter(Boolean);
  const totalDebt = debtParts.length ? debtParts.reduce((s, x) => s + x!.value, 0) : null;
  const ocf = v(ttm.operatingCashFlow);
  const capex = v(ttm.capex);
  const fcf = ocf != null && capex != null ? ocf - capex : null;
  const rev = v(ttm.revenue);
  const interest = v(ttm.interestExpense);

  return {
    entityName: cf.entityName,
    cik: String(cf.cik).padStart(10, "0"),
    asOf,
    latestFiled,
    latestPeriodEnd: latestEnd,
    ttm,
    ttmPriorYear: ttmPrior,
    balance,
    derived: {
      totalDebt,
      freeCashFlowTtm: fcf,
      grossMargin: ratio(v(ttm.grossProfit), rev),
      operatingMargin: ratio(v(ttm.operatingIncome), rev),
      netMargin: ratio(v(ttm.netIncome), rev),
      fcfMargin: ratio(fcf, rev),
      roe: v(balance.equity) != null && v(balance.equity)! > 0 ? ratio(v(ttm.netIncome), v(balance.equity)) : null,
      debtToEquity: v(balance.equity) != null && v(balance.equity)! > 0 ? ratio(totalDebt, v(balance.equity)) : null,
      revenueGrowthYoY: growth(rev, v(ttmPrior.revenue)),
      netIncomeGrowthYoY: growth(v(ttm.netIncome), v(ttmPrior.netIncome)),
      epsGrowthYoY: growth(v(ttm.epsDiluted), v(ttmPrior.epsDiluted)),
      interestCoverage: interest && interest > 0 ? ratio(v(ttm.operatingIncome), interest) : null,
    },
    annual,
    quarterly,
    missing,
  };
}

export interface Valuation {
  price: number;
  priceDate: string;
  marketCap: number | null;
  enterpriseValue: number | null;
  pe: number | null;
  ps: number | null;
  pb: number | null;
  evToEbit: number | null;
  fcfYield: number | null;
  earningsYield: number | null;
}

/** Ratios de valoración con un precio observado (fecha explícita). */
export function valuation(f: FundamentalsData, price: number, priceDate: string): Valuation {
  const shares = f.balance.sharesOutstanding?.value ?? null;
  const mcap = shares ? shares * price : null;
  const cash = f.balance.cash?.value ?? 0;
  const ev = mcap != null && f.derived.totalDebt != null ? mcap + f.derived.totalDebt - cash : null;
  const ni = f.ttm.netIncome?.value ?? null;
  return {
    price,
    priceDate,
    marketCap: mcap,
    enterpriseValue: ev,
    pe: mcap && ni && ni > 0 ? mcap / ni : null,
    ps: ratio(mcap, f.ttm.revenue?.value),
    pb: f.balance.equity && f.balance.equity.value > 0 ? ratio(mcap, f.balance.equity.value) : null,
    evToEbit: ev && f.ttm.operatingIncome && f.ttm.operatingIncome.value > 0 ? ev / f.ttm.operatingIncome.value : null,
    fcfYield: ratio(f.derived.freeCashFlowTtm, mcap),
    earningsYield: ratio(ni, mcap),
  };
}
