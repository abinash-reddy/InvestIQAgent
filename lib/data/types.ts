/**
 * Core financial data types. Every number in the app is a DataPoint that
 * carries its own provenance: unit, reporting period, source and status.
 */

export type DataStatus =
  | "reported" // taken directly from a filing / XBRL fact (historical)
  | "derived" // calculated from reported inputs; formula is recorded
  | "manual" // entered by the user
  | "delayed" // market data that is not real time (e.g. end of day)
  | "unavailable"; // no value could be sourced; never substituted

export type SourceKind = "sec-xbrl" | "sec-filing" | "sec-registry" | "manual" | "document" | "quote" | "web-grounding";

export interface SourceRef {
  id: string;
  kind: SourceKind;
  name: string;
  url?: string;
  /** ISO timestamp of when this app retrieved the data. */
  retrievedAt: string;
  detail?: string;
}

export interface DataPoint {
  value: number | null;
  /** Currency code (USD), "USD/share", "shares", "%" or "x". */
  unit: string;
  status: DataStatus;
  /** ISO date of the period end the value refers to. */
  periodEnd?: string;
  fiscalLabel?: string;
  /** Filing form the fact came from, e.g. 10-K. */
  form?: string;
  /** ISO date the filing was filed. */
  filed?: string;
  /** XBRL concept, e.g. us-gaap:Revenues. */
  tag?: string;
  filingUrl?: string;
  sourceId?: string;
  /** For derived values: the formula with its inputs. */
  formula?: string;
  note?: string;
}

export const METRIC_KEYS = [
  "revenue",
  "costOfRevenue",
  "grossProfit",
  "operatingIncome",
  "pretaxIncome",
  "incomeTax",
  "netIncome",
  "epsDiluted",
  "dilutedShares",
  "depreciationAmortization",
  "totalAssets",
  "currentAssets",
  "cash",
  "totalLiabilities",
  "currentLiabilities",
  "totalDebt",
  "equity",
  "operatingCashFlow",
  "capex",
  "freeCashFlow",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export const RATIO_KEYS = [
  "revenueGrowth",
  "grossMargin",
  "operatingMargin",
  "netMargin",
  "epsGrowth",
  "fcfMargin",
  "debtToEquity",
  "netDebt",
  "currentRatio",
  "roe",
  "roic",
] as const;
export type RatioKey = (typeof RATIO_KEYS)[number];

export const VALUATION_KEYS = ["marketCap", "enterpriseValue", "pe", "ps", "pb", "evEbitda"] as const;
export type ValuationKey = (typeof VALUATION_KEYS)[number];

export type MetricKind = "money" | "perShare" | "shares" | "percent" | "multiple";

export interface MetricMeta {
  label: string;
  kind: MetricKind;
  statement: "income" | "balance" | "cashflow" | "ratio" | "valuation";
}

export const METRIC_META: Record<MetricKey | RatioKey | ValuationKey, MetricMeta> = {
  revenue: { label: "Revenue", kind: "money", statement: "income" },
  costOfRevenue: { label: "Cost of revenue", kind: "money", statement: "income" },
  grossProfit: { label: "Gross profit", kind: "money", statement: "income" },
  operatingIncome: { label: "Operating income", kind: "money", statement: "income" },
  pretaxIncome: { label: "Pre-tax income", kind: "money", statement: "income" },
  incomeTax: { label: "Income tax expense", kind: "money", statement: "income" },
  netIncome: { label: "Net income", kind: "money", statement: "income" },
  epsDiluted: { label: "Diluted EPS", kind: "perShare", statement: "income" },
  dilutedShares: { label: "Diluted weighted shares", kind: "shares", statement: "income" },
  depreciationAmortization: { label: "Depreciation and amortization", kind: "money", statement: "cashflow" },
  totalAssets: { label: "Total assets", kind: "money", statement: "balance" },
  currentAssets: { label: "Current assets", kind: "money", statement: "balance" },
  cash: { label: "Cash and equivalents", kind: "money", statement: "balance" },
  totalLiabilities: { label: "Total liabilities", kind: "money", statement: "balance" },
  currentLiabilities: { label: "Current liabilities", kind: "money", statement: "balance" },
  totalDebt: { label: "Total debt", kind: "money", statement: "balance" },
  equity: { label: "Shareholders' equity", kind: "money", statement: "balance" },
  operatingCashFlow: { label: "Operating cash flow", kind: "money", statement: "cashflow" },
  capex: { label: "Capital expenditures", kind: "money", statement: "cashflow" },
  freeCashFlow: { label: "Free cash flow", kind: "money", statement: "cashflow" },
  revenueGrowth: { label: "Revenue growth", kind: "percent", statement: "ratio" },
  grossMargin: { label: "Gross margin", kind: "percent", statement: "ratio" },
  operatingMargin: { label: "Operating margin", kind: "percent", statement: "ratio" },
  netMargin: { label: "Net profit margin", kind: "percent", statement: "ratio" },
  epsGrowth: { label: "EPS growth", kind: "percent", statement: "ratio" },
  fcfMargin: { label: "Free cash flow margin", kind: "percent", statement: "ratio" },
  debtToEquity: { label: "Debt to equity", kind: "multiple", statement: "ratio" },
  netDebt: { label: "Net debt", kind: "money", statement: "ratio" },
  currentRatio: { label: "Current ratio", kind: "multiple", statement: "ratio" },
  roe: { label: "Return on equity", kind: "percent", statement: "ratio" },
  roic: { label: "Return on invested capital", kind: "percent", statement: "ratio" },
  marketCap: { label: "Market capitalization", kind: "money", statement: "valuation" },
  enterpriseValue: { label: "Enterprise value", kind: "money", statement: "valuation" },
  pe: { label: "Price to earnings", kind: "multiple", statement: "valuation" },
  ps: { label: "Price to sales", kind: "multiple", statement: "valuation" },
  pb: { label: "Price to book", kind: "multiple", statement: "valuation" },
  evEbitda: { label: "EV / EBITDA", kind: "multiple", statement: "valuation" },
};

export interface FiscalPeriod {
  /** e.g. FY2025: the calendar year in which the fiscal year ended. */
  label: string;
  fiscalYear: number;
  periodEnd: string;
  metrics: Record<MetricKey, DataPoint>;
  ratios: Record<RatioKey, DataPoint>;
}

export interface CompanyIdentity {
  /** Stable id: SEC CIK (10 digits) or a manual id. */
  id: string;
  origin: "sec" | "manual";
  name: string;
  ticker?: string;
  cik?: string;
  exchange?: string;
  sic?: string;
  industry?: string;
  fiscalYearEnd?: string;
  location?: string;
  website?: string;
  entityType?: string;
}

export interface FilingRef {
  form: string;
  filed: string;
  reportDate?: string;
  accession: string;
  url: string;
  description?: string;
}

export interface CompanyFinancials {
  identity: CompanyIdentity;
  currency: string;
  /** Oldest first. */
  periods: FiscalPeriod[];
  sharesOutstanding: DataPoint;
  filings: FilingRef[];
  sources: SourceRef[];
  warnings: string[];
  retrievedAt: string;
}

export interface CompanyMatch {
  id: string;
  cik: string;
  name: string;
  ticker: string;
  exchange?: string;
}

export interface PriceInput {
  price: number;
  currency: string;
  asOf: string;
  status: "manual" | "delayed";
  sourceName: string;
  sourceUrl?: string;
}

export interface Valuation {
  price: PriceInput | null;
  basisPeriod?: string;
  metrics: Record<ValuationKey, DataPoint>;
  notes: string[];
}

export interface ManualYear {
  fiscalYear: number;
  periodEnd: string;
  values: Partial<Record<MetricKey, number | null>>;
}

export interface ManualDataset {
  id: string;
  name: string;
  ticker?: string;
  industry?: string;
  currency: string;
  /** Multiplier applied to money values as typed, e.g. 1e6 for "in millions". */
  scale: number;
  sharesOutstanding?: number | null;
  sourceNote?: string;
  years: ManualYear[];
  updatedAt: string;
}

export function unavailable(unit: string, note: string, extra: Partial<DataPoint> = {}): DataPoint {
  return { value: null, unit, status: "unavailable", note, ...extra };
}
