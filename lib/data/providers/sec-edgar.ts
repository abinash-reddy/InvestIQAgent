import "server-only";
import { computeRatios, deriveMetrics } from "../calculations";
import {
  type CompanyFinancials,
  type CompanyIdentity,
  type CompanyMatch,
  type DataPoint,
  type FilingRef,
  type FiscalPeriod,
  type MetricKey,
  type SourceRef,
  METRIC_KEYS,
  unavailable,
} from "../types";

/**
 * SEC EDGAR adapter. Uses only the SEC's official public endpoints:
 *  - company_tickers_exchange.json  (ticker and name registry)
 *  - data.sec.gov/submissions       (company profile and filing index)
 *  - data.sec.gov/api/xbrl/companyfacts (XBRL financial facts)
 *  - sec.gov/Archives               (the filing documents themselves)
 * No API key is required. The SEC asks automated clients to identify
 * themselves; set SEC_USER_AGENT to "Your Name your@email" in production.
 */

const DEFAULT_UA = "InvestIQ-AI/1.0 research-app contact-not-configured@investiq.invalid";
const userAgent = () => process.env.SEC_USER_AGENT?.trim() || DEFAULT_UA;
export const secUserAgentIsDefault = () => !process.env.SEC_USER_AGENT?.trim();

export class DataSourceError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "rate_limited" | "unreachable" | "bad_response",
    public status?: number,
  ) {
    super(message);
    this.name = "DataSourceError";
  }
}

const cache = new Map<string, { at: number; value: unknown }>();
const MAX_ENTRIES = 40;

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  return value;
}

async function secFetch(url: string, as: "json" | "text", timeoutMs = 25_000): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": userAgent(), Accept: as === "json" ? "application/json" : "text/html,*/*", "Accept-Encoding": "gzip, deflate" },
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (res.status === 404) throw new DataSourceError("SEC EDGAR has no record at this address.", "not_found", 404);
      if (res.status === 429 || res.status === 403) {
        throw new DataSourceError(
          "SEC EDGAR refused the request (rate limit or unidentified client). Set SEC_USER_AGENT to your name and email, then try again.",
          "rate_limited",
          res.status,
        );
      }
      if (!res.ok) throw new DataSourceError(`SEC EDGAR returned HTTP ${res.status}.`, "bad_response", res.status);
      return as === "json" ? await res.json() : await res.text();
    } catch (err) {
      lastError = err;
      if (err instanceof DataSourceError && err.code !== "bad_response") throw err;
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  if (lastError instanceof DataSourceError) throw lastError;
  throw new DataSourceError("SEC EDGAR could not be reached. Check the network connection and try again.", "unreachable");
}

export const padCik = (cik: string | number) => String(cik).replace(/\D/g, "").padStart(10, "0");

/* ------------------------------------------------------------------ */
/* Company registry and search                                         */
/* ------------------------------------------------------------------ */

async function loadRegistry(): Promise<CompanyMatch[]> {
  return cached("registry", 24 * 3600_000, async () => {
    const raw = (await secFetch("https://www.sec.gov/files/company_tickers_exchange.json", "json")) as { fields: string[]; data: unknown[][] };
    const f = raw.fields ?? ["cik", "name", "ticker", "exchange"];
    const idx = { cik: f.indexOf("cik"), name: f.indexOf("name"), ticker: f.indexOf("ticker"), exchange: f.indexOf("exchange") };
    return raw.data.map((row) => {
      const cik = padCik(row[idx.cik] as number);
      return { id: cik, cik, name: String(row[idx.name]), ticker: String(row[idx.ticker] ?? "").toUpperCase(), exchange: (row[idx.exchange] as string) || undefined };
    });
  });
}

const STOP = new Set(["inc", "corp", "corporation", "co", "company", "ltd", "plc", "the", "holdings", "group", "sa", "nv", "ag", "limited", "incorporated", "class", "com"]);
export const nameTokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t));

export interface SearchResult {
  matches: CompanyMatch[];
  /** True when the query equals a listed ticker exactly. */
  exactTicker: boolean;
}

export async function searchCompanies(query: string, limit = 8): Promise<SearchResult> {
  const q = query.trim();
  if (!q) return { matches: [], exactTicker: false };
  const registry = await loadRegistry();
  const upper = q.toUpperCase().replace(/\s+/g, "");
  const tokens = nameTokens(q);
  const scored: { m: CompanyMatch; score: number }[] = [];
  let exactTicker = false;
  registry.forEach((m, rank) => {
    let score = 0;
    const tickerPlain = m.ticker.replace(/[-.]/g, "");
    if (m.ticker === upper || tickerPlain === upper.replace(/[-.]/g, "")) {
      score = 1000;
      exactTicker = true;
    } else if (/^\d{1,10}$/.test(q) && m.cik === padCik(q)) score = 900;
    else {
      const nt = nameTokens(m.name);
      const name = nt.join(" ");
      if (tokens.length && name === tokens.join(" ")) score = 800;
      else if (tokens.length && tokens.every((t) => nt.includes(t))) score = 600 - nt.length * 5;
      else if (tokens.length && tokens.every((t) => nt.some((n) => n.startsWith(t)))) score = 400 - nt.length * 5;
      else if (q.length >= 2 && m.ticker.startsWith(upper)) score = 200;
    }
    // The registry is ordered by market capitalisation, so rank breaks ties.
    if (score > 0) scored.push({ m, score: score - rank / 100_000 });
  });
  scored.sort((a, b) => b.score - a.score);
  return { matches: scored.slice(0, limit).map((s) => s.m), exactTicker };
}

export async function findByCik(cik: string): Promise<CompanyMatch | null> {
  const registry = await loadRegistry();
  return registry.find((m) => m.cik === padCik(cik)) ?? null;
}

/* ------------------------------------------------------------------ */
/* Profile and filings                                                 */
/* ------------------------------------------------------------------ */

interface Submissions {
  cik: string;
  name: string;
  entityType?: string;
  sic?: string;
  sicDescription?: string;
  tickers?: string[];
  exchanges?: string[];
  fiscalYearEnd?: string;
  website?: string;
  addresses?: { business?: { city?: string; stateOrCountryDescription?: string; stateOrCountry?: string } };
  filings: { recent: Record<string, (string | number)[]> };
}

const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "40-F", "40-F/A"]);
const NOTABLE_FORMS = new Set([...ANNUAL_FORMS, "10-Q", "8-K", "6-K", "DEF 14A"]);

export async function getProfile(cikRaw: string, preferTicker?: string): Promise<{ identity: CompanyIdentity; filings: FilingRef[]; source: SourceRef }> {
  const cik = padCik(cikRaw);
  const url = `https://data.sec.gov/submissions/CIK${cik}.json`;
  const { sub, at } = await cached(`sub:${cik}`, 3600_000, async () => ({ sub: (await secFetch(url, "json")) as Submissions, at: new Date().toISOString() }));
  const r = sub.filings.recent;
  const cikInt = String(Number(cik));
  const filings: FilingRef[] = [];
  let hasAnnual = false;
  for (let i = 0; i < (r.form?.length ?? 0); i++) {
    const form = String(r.form[i]);
    if (!NOTABLE_FORMS.has(form)) continue;
    // Keep the 12 most recent notable filings, and always the latest annual report.
    const annual = ANNUAL_FORMS.has(form);
    if (filings.length >= 12 && (!annual || hasAnnual)) {
      if (hasAnnual) break;
      continue;
    }
    if (annual) hasAnnual = true;
    const accession = String(r.accessionNumber[i]);
    filings.push({
      form,
      filed: String(r.filingDate[i]),
      reportDate: r.reportDate[i] ? String(r.reportDate[i]) : undefined,
      accession,
      description: r.primaryDocDescription?.[i] ? String(r.primaryDocDescription[i]) : undefined,
      url: `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accession.replace(/-/g, "")}/${r.primaryDocument[i]}`,
    });
  }
  const biz = sub.addresses?.business;
  const tickers = sub.tickers ?? [];
  const ticker = preferTicker && tickers.includes(preferTicker.toUpperCase()) ? preferTicker.toUpperCase() : tickers[0];
  const fye = sub.fiscalYearEnd && sub.fiscalYearEnd.length === 4 ? `${sub.fiscalYearEnd.slice(0, 2)}-${sub.fiscalYearEnd.slice(2)}` : undefined;
  return {
    identity: {
      id: cik,
      origin: "sec",
      cik,
      name: sub.name,
      ticker,
      exchange: sub.exchanges?.[Math.max(0, tickers.indexOf(ticker ?? ""))] ?? sub.exchanges?.[0],
      sic: sub.sic,
      industry: sub.sicDescription,
      fiscalYearEnd: fye,
      location: [biz?.city, biz?.stateOrCountryDescription ?? biz?.stateOrCountry].filter(Boolean).join(", ") || undefined,
      website: sub.website || undefined,
      entityType: sub.entityType,
    },
    filings,
    source: { id: `sec-sub-${cik}`, kind: "sec-registry", name: `SEC EDGAR company profile and filing index: ${sub.name}`, url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-K`, retrievedAt: at },
  };
}

/* ------------------------------------------------------------------ */
/* XBRL company facts → fiscal periods                                 */
/* ------------------------------------------------------------------ */

interface Fact {
  start?: string;
  end: string;
  val: number;
  accn: string;
  form: string;
  filed: string;
}
export interface CompanyFacts {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { label?: string; units: Record<string, Fact[]> }>>;
}

type Concept = { tax: string; tag: string };
const g = (...tags: string[]): Concept[] => tags.map((tag) => ({ tax: "us-gaap", tag }));
const i = (...tags: string[]): Concept[] => tags.map((tag) => ({ tax: "ifrs-full", tag }));

/** Ordered by preference. The first concept that has a value for a period wins. */
const CONCEPTS: Record<Exclude<MetricKey, "totalDebt" | "freeCashFlow">, { concepts: Concept[]; duration: boolean; unit: "money" | "perShare" | "shares" }> = {
  revenue: {
    concepts: [...g("Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "SalesRevenueGoodsNet"), ...i("Revenue", "RevenueFromContractsWithCustomers")],
    duration: true,
    unit: "money",
  },
  costOfRevenue: { concepts: [...g("CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"), ...i("CostOfSales")], duration: true, unit: "money" },
  grossProfit: { concepts: [...g("GrossProfit"), ...i("GrossProfit")], duration: true, unit: "money" },
  operatingIncome: { concepts: [...g("OperatingIncomeLoss"), ...i("ProfitLossFromOperatingActivities")], duration: true, unit: "money" },
  pretaxIncome: {
    concepts: [
      ...g(
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic",
      ),
      ...i("ProfitLossBeforeTax"),
    ],
    duration: true,
    unit: "money",
  },
  incomeTax: { concepts: [...g("IncomeTaxExpenseBenefit"), ...i("IncomeTaxExpenseContinuingOperations")], duration: true, unit: "money" },
  netIncome: { concepts: [...g("NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"), ...i("ProfitLossAttributableToOwnersOfParent", "ProfitLoss")], duration: true, unit: "money" },
  epsDiluted: { concepts: [...g("EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted"), ...i("DilutedEarningsLossPerShare")], duration: true, unit: "perShare" },
  dilutedShares: { concepts: [...g("WeightedAverageNumberOfDilutedSharesOutstanding"), ...i("AdjustedWeightedAverageShares")], duration: true, unit: "shares" },
  depreciationAmortization: {
    concepts: [...g("DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet"), ...i("DepreciationAndAmortisationExpense")],
    duration: true,
    unit: "money",
  },
  totalAssets: { concepts: [...g("Assets"), ...i("Assets")], duration: false, unit: "money" },
  currentAssets: { concepts: [...g("AssetsCurrent"), ...i("CurrentAssets")], duration: false, unit: "money" },
  cash: { concepts: [...g("CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"), ...i("CashAndCashEquivalents")], duration: false, unit: "money" },
  totalLiabilities: { concepts: [...g("Liabilities"), ...i("Liabilities")], duration: false, unit: "money" },
  currentLiabilities: { concepts: [...g("LiabilitiesCurrent"), ...i("CurrentLiabilities")], duration: false, unit: "money" },
  equity: { concepts: [...g("StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"), ...i("EquityAttributableToOwnersOfParent", "Equity")], duration: false, unit: "money" },
  operatingCashFlow: { concepts: [...g("NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"), ...i("CashFlowsFromUsedInOperatingActivities")], duration: true, unit: "money" },
  capex: {
    concepts: [...g("PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"), ...i("PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities")],
    duration: true,
    unit: "money",
  },
};

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** Annual facts for one concept, keyed by period end. Latest filing wins (captures restatements). */
function annualSeries(facts: CompanyFacts, c: Concept, unitKey: string, duration: boolean): Map<string, Fact> {
  const out = new Map<string, Fact>();
  const list = facts.facts[c.tax]?.[c.tag]?.units?.[unitKey];
  if (!list) return out;
  for (const f of list) {
    if (!ANNUAL_FORMS.has(f.form)) continue;
    if (duration) {
      if (!f.start) continue;
      const d = days(f.start, f.end);
      if (d < 345 || d > 380) continue;
    } else if (f.start) continue;
    const prev = out.get(f.end);
    if (!prev || f.filed > prev.filed) out.set(f.end, f);
  }
  return out;
}

function detectCurrency(facts: CompanyFacts): string {
  const counts = new Map<string, number>();
  for (const key of ["netIncome", "revenue", "totalAssets"] as const) {
    for (const c of CONCEPTS[key].concepts) {
      const units = facts.facts[c.tax]?.[c.tag]?.units;
      if (!units) continue;
      for (const [u, list] of Object.entries(units)) {
        if (!/^[A-Z]{3}$/.test(u)) continue;
        counts.set(u, (counts.get(u) ?? 0) + list.filter((f) => ANNUAL_FORMS.has(f.form)).length);
      }
    }
  }
  if (!counts.size) return "USD";
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

export interface BuildOptions {
  years: number;
  retrievedAt: string;
}

/** Pure transformation of an SEC companyfacts payload into fiscal periods. Exported for tests. */
export function buildFinancialsFromFacts(facts: CompanyFacts, identity: CompanyIdentity, filings: FilingRef[], opts: BuildOptions): CompanyFinancials {
  const cik = padCik(facts.cik);
  const cikInt = String(Number(cik));
  const currency = detectCurrency(facts);
  const warnings: string[] = [];
  const sourceId = `sec-xbrl-${cik}`;
  const source: SourceRef = {
    id: sourceId,
    kind: "sec-xbrl",
    name: `SEC EDGAR XBRL company facts: ${facts.entityName}`,
    url: `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`,
    retrievedAt: opts.retrievedAt,
    detail: "Figures as reported by the company in annual filings (10-K, 20-F or 40-F). Historical, not real time.",
  };
  const unitKey = (u: "money" | "perShare" | "shares") => (u === "money" ? currency : u === "perShare" ? `${currency}/shares` : "shares");
  const displayUnit = (u: "money" | "perShare" | "shares") => (u === "money" ? currency : u === "perShare" ? `${currency}/share` : "shares");

  const series = {} as Record<keyof typeof CONCEPTS, { c: Concept; map: Map<string, Fact> }[]>;
  for (const key of Object.keys(CONCEPTS) as (keyof typeof CONCEPTS)[]) {
    const def = CONCEPTS[key];
    series[key] = def.concepts.map((c) => ({ c, map: annualSeries(facts, c, unitKey(def.unit), def.duration) })).filter((s) => s.map.size > 0);
  }

  // Fiscal year ends are anchored on income statement facts.
  const ends = new Set<string>();
  for (const key of ["revenue", "netIncome"] as const) for (const s of series[key]) for (const e of s.map.keys()) ends.add(e);
  const sortedEnds = [...ends].sort();
  // Drop stub periods: keep only ends roughly a year apart from their neighbour.
  const fiscalEnds: string[] = [];
  for (const e of sortedEnds) {
    const last = fiscalEnds[fiscalEnds.length - 1];
    if (last && days(last, e) < 300) fiscalEnds[fiscalEnds.length - 1] = e;
    else fiscalEnds.push(e);
  }
  // One extra year is kept internally so the first displayed year can show growth.
  const window = fiscalEnds.slice(-(opts.years + 1));

  const point = (key: keyof typeof CONCEPTS, end: string, label: string): DataPoint => {
    const def = CONCEPTS[key];
    for (const s of series[key]) {
      const f = s.map.get(end);
      if (!f) continue;
      return {
        value: f.val,
        unit: displayUnit(def.unit),
        status: "reported",
        periodEnd: end,
        fiscalLabel: label,
        form: f.form,
        filed: f.filed,
        tag: `${s.c.tax}:${s.c.tag}`,
        filingUrl: `https://www.sec.gov/Archives/edgar/data/${cikInt}/${f.accn.replace(/-/g, "")}/${f.accn}-index.htm`,
        sourceId,
      };
    }
    return unavailable(displayUnit(def.unit), "Data unavailable: not reported under a recognised XBRL concept for this period.", { periodEnd: end, fiscalLabel: label });
  };

  const instant = (tag: string, end: string, tax = "us-gaap"): { f: Fact; tag: string } | null => {
    const f = annualSeries(facts, { tax, tag }, currency, false).get(end);
    return f ? { f, tag: `${tax}:${tag}` } : null;
  };

  const debtPoint = (end: string, label: string): DataPoint => {
    const stamp = { periodEnd: end, fiscalLabel: label };
    const combined = instant("DebtLongtermAndShorttermCombinedAmount", end) ?? instant("Borrowings", end, "ifrs-full");
    const base = (hit: { f: Fact; tag: string }, value: number, parts: string[]): DataPoint => ({
      value,
      unit: currency,
      status: parts.length > 1 ? "derived" : "reported",
      ...stamp,
      form: hit.f.form,
      filed: hit.f.filed,
      tag: parts.length > 1 ? undefined : hit.tag,
      formula: parts.length > 1 ? parts.join(" + ") : undefined,
      filingUrl: `https://www.sec.gov/Archives/edgar/data/${cikInt}/${hit.f.accn.replace(/-/g, "")}/${hit.f.accn}-index.htm`,
      sourceId,
      note: "Borrowings only. Excludes operating lease liabilities.",
    });
    if (combined) return base(combined, combined.f.val, [combined.tag]);
    const parts: string[] = [];
    let total = 0;
    let first: { f: Fact; tag: string } | null = null;
    const add = (hit: { f: Fact; tag: string } | null) => {
      if (!hit) return false;
      total += hit.f.val;
      parts.push(hit.tag);
      first ??= hit;
      return true;
    };
    if (!add(instant("LongTermDebt", end))) {
      const nonCurrent = add(instant("LongTermDebtNoncurrent", end));
      const current = add(instant("LongTermDebtCurrent", end));
      if (!nonCurrent && !current) {
        if (!add(instant("LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities", end))) {
          add(instant("LongTermDebtAndCapitalLeaseObligations", end));
          add(instant("LongTermDebtAndCapitalLeaseObligationsCurrent", end));
        }
        add(instant("NoncurrentPortionOfNoncurrentBorrowings", end, "ifrs-full")) || add(instant("LongtermBorrowings", end, "ifrs-full"));
        add(instant("CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings", end, "ifrs-full")) || add(instant("ShorttermBorrowings", end, "ifrs-full"));
      }
    }
    add(instant("ShortTermBorrowings", end)) || add(instant("CommercialPaper", end));
    if (!first) return unavailable(currency, "Data unavailable: no debt concept reported for this period. The company may have no borrowings or may report debt under a custom tag.", stamp);
    return base(first, total, parts);
  };

  const all: FiscalPeriod[] = window.map((end) => {
    const fiscalYear = Number(end.slice(0, 4));
    const label = `FY${fiscalYear}`;
    const metrics = {} as Record<MetricKey, DataPoint>;
    for (const key of METRIC_KEYS) {
      if (key === "totalDebt") metrics[key] = debtPoint(end, label);
      else if (key === "freeCashFlow") metrics[key] = unavailable(currency, "", { periodEnd: end, fiscalLabel: label });
      else metrics[key] = point(key, end, label);
    }
    const capex = metrics.capex;
    if (capex.value !== null) capex.value = Math.abs(capex.value);
    return { label, fiscalYear, periodEnd: end, metrics: deriveMetrics(metrics, { periodEnd: end, label }), ratios: {} as FiscalPeriod["ratios"] };
  });
  all.forEach((p, idx) => (p.ratios = computeRatios(p, idx > 0 ? all[idx - 1] : null)));
  const periods = all.length > opts.years ? all.slice(1) : all;

  if (!periods.length) warnings.push("No annual XBRL financial statements were found for this company on SEC EDGAR. It may file in a format without structured data.");
  if (currency !== "USD") warnings.push(`Financial statements are reported in ${currency}. No currency conversion is applied.`);
  const latest = periods[periods.length - 1];
  if (latest) {
    const gaps = METRIC_KEYS.filter((k) => latest.metrics[k].value === null);
    if (gaps.length) warnings.push(`${latest.label}: ${gaps.length} of ${METRIC_KEYS.length} tracked metrics are unavailable from XBRL data.`);
  }

  // Shares outstanding: cover page figure first, then balance sheet, then weighted diluted shares.
  let sharesOutstanding: DataPoint = unavailable("shares", "Data unavailable: no share count reported in structured data.");
  const cover = facts.facts.dei?.EntityCommonStockSharesOutstanding?.units?.shares;
  const bs = facts.facts["us-gaap"]?.CommonStockSharesOutstanding?.units?.shares;
  const pick = (list: Fact[] | undefined) => (list?.length ? [...list].sort((a, b) => (a.end === b.end ? a.filed.localeCompare(b.filed) : a.end.localeCompare(b.end))).at(-1)! : null);
  const c = pick(cover);
  const b = pick(bs);
  const chosen = c && (!b || c.end >= b.end) ? { f: c, tag: "dei:EntityCommonStockSharesOutstanding", note: "cover page share count" } : b ? { f: b, tag: "us-gaap:CommonStockSharesOutstanding", note: "balance sheet share count" } : null;
  if (chosen) {
    sharesOutstanding = { value: chosen.f.val, unit: "shares", status: "reported", periodEnd: chosen.f.end, form: chosen.f.form, filed: chosen.f.filed, tag: chosen.tag, sourceId, note: chosen.note };
  } else if (latest && latest.metrics.dilutedShares.value !== null) {
    sharesOutstanding = { ...latest.metrics.dilutedShares, note: `weighted average diluted shares for ${latest.label}, used because no point-in-time share count is reported` };
    warnings.push("No point-in-time share count is reported in structured data (common for multi-class share structures). Weighted average diluted shares are used for market capitalization.");
  }

  return { identity, currency, periods, sharesOutstanding, filings, sources: [source], warnings, retrievedAt: opts.retrievedAt };
}

export async function getFinancials(cikRaw: string, years: number, preferTicker?: string): Promise<CompanyFinancials> {
  const cik = padCik(cikRaw);
  const profile = await getProfile(cik, preferTicker);
  let payload: { facts: CompanyFacts; at: string };
  try {
    payload = await cached(`facts:${cik}`, 3600_000, async () => ({
      facts: (await secFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, "json", 40_000)) as CompanyFacts,
      at: new Date().toISOString(),
    }));
  } catch (err) {
    if (err instanceof DataSourceError && err.code === "not_found") {
      const at = new Date().toISOString();
      return {
        identity: profile.identity,
        currency: "USD",
        periods: [],
        sharesOutstanding: unavailable("shares", "Data unavailable."),
        filings: profile.filings,
        sources: [profile.source],
        warnings: ["SEC EDGAR holds no structured (XBRL) financial data for this entity. Financial metrics are unavailable; you can enter them manually or upload a report."],
        retrievedAt: at,
      };
    }
    throw err;
  }
  const fin = buildFinancialsFromFacts(payload.facts, profile.identity, profile.filings, { years, retrievedAt: payload.at });
  fin.sources.push(profile.source);
  return fin;
}

/* ------------------------------------------------------------------ */
/* Filing text (business description, risk factors, MD&A)              */
/* ------------------------------------------------------------------ */

export interface FilingExcerpts {
  filing: FilingRef;
  source: SourceRef;
  business?: string;
  risks?: string;
  mdna?: string;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|ix:header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#8217;|&rsquo;|&#x2019;/gi, "'")
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;|&quot;/gi, '"')
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/gi, "-")
    .replace(/&#\d+;|&[a-z]+;/gi, " ")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** Finds the longest span between a start heading and the next end heading (skips the table of contents). */
export function extractSection(text: string, start: RegExp, end: RegExp, maxChars: number): string | undefined {
  const starts = [...text.matchAll(new RegExp(start.source, "gi"))].map((m) => m.index!);
  const ends = [...text.matchAll(new RegExp(end.source, "gi"))].map((m) => m.index!);
  let best: [number, number] | null = null;
  // Pair each end heading with the closest start heading before it, then keep the longest pair.
  for (const e of ends) {
    const s = starts.filter((x) => x < e - 200).at(-1);
    if (s === undefined) continue;
    if (!best || e - s > best[1] - best[0]) best = [s, e];
  }
  if (!best || best[1] - best[0] < 1500) return undefined;
  const section = text.slice(best[0], best[1]).trim();
  return section.length > maxChars ? `${section.slice(0, maxChars)}\n[excerpt truncated]` : section;
}

export async function getFilingExcerpts(filings: FilingRef[], maxChars: number): Promise<FilingExcerpts | null> {
  const filing = filings.find((f) => f.form === "10-K") ?? filings.find((f) => f.form === "20-F" || f.form === "40-F");
  if (!filing) return null;
  const { text, at } = await cached(`doc:${filing.accession}`, 6 * 3600_000, async () => ({
    text: htmlToText((await secFetch(filing.url, "text", 45_000)) as string),
    at: new Date().toISOString(),
  }));
  const is10k = filing.form === "10-K";
  const business = is10k
    ? extractSection(text, /item\s*1\.?\s*business/, /item\s*1a\.?\s*risk\s*factors/, maxChars)
    : extractSection(text, /item\s*4\.?\s*information\s*on\s*the\s*company/, /item\s*4a\.?\s*unresolved|item\s*5\.?\s*operating/, maxChars);
  const risks = is10k
    ? extractSection(text, /item\s*1a\.?\s*risk\s*factors/, /item\s*1b\.?\s*unresolved|item\s*1c\.?\s*cybersecurity|item\s*2\.?\s*properties/, maxChars)
    : extractSection(text, /risk\s*factors/, /item\s*4\.?\s*information\s*on\s*the\s*company/, maxChars);
  const mdna = is10k
    ? extractSection(text, /item\s*7\.?\s*management.s\s*discussion/, /item\s*7a\.?\s*quantitative|item\s*8\.?\s*financial\s*statements/, Math.round(maxChars * 0.8))
    : extractSection(text, /item\s*5\.?\s*operating\s*and\s*financial\s*review/, /item\s*6\.?\s*directors/, Math.round(maxChars * 0.8));
  if (!business && !risks && !mdna) return null;
  return {
    filing,
    business,
    risks,
    mdna,
    source: {
      id: `sec-filing-${filing.accession}`,
      kind: "sec-filing",
      name: `Form ${filing.form} filed ${filing.filed}${filing.reportDate ? ` for the period ending ${filing.reportDate}` : ""}`,
      url: filing.url,
      retrievedAt: at,
      detail: `Sections read: ${[business && "Business", risks && "Risk factors", mdna && "Management's discussion and analysis"].filter(Boolean).join(", ")}.`,
    },
  };
}
