import {
  type DataPoint,
  type FiscalPeriod,
  type MetricKey,
  type PriceInput,
  type RatioKey,
  type Valuation,
  type ValuationKey,
  METRIC_META,
  RATIO_KEYS,
  unavailable,
} from "./types";

type Metrics = Record<MetricKey, DataPoint>;

const num = (dp: DataPoint | undefined): number | null =>
  dp && dp.value !== null && Number.isFinite(dp.value) ? dp.value : null;

function missing(metrics: Metrics, keys: MetricKey[], prefix = ""): string[] {
  return keys.filter((k) => num(metrics[k]) === null).map((k) => `${prefix}${METRIC_META[k].label.toLowerCase()}`);
}

function derived(value: number, unit: string, formula: string, period: Pick<FiscalPeriod, "periodEnd" | "label">, note?: string): DataPoint {
  return { value, unit, status: "derived", formula, periodEnd: period.periodEnd, fiscalLabel: period.label, note };
}

function na(unit: string, missingInputs: string[], period: Pick<FiscalPeriod, "periodEnd" | "label">): DataPoint {
  return unavailable(unit, `Not calculated: missing ${missingInputs.join(", ")}.`, {
    periodEnd: period.periodEnd,
    fiscalLabel: period.label,
  });
}

/** Fill in metrics that are simple arithmetic on reported inputs (gross profit, free cash flow). */
export function deriveMetrics(metrics: Metrics, period: Pick<FiscalPeriod, "periodEnd" | "label">): Metrics {
  const out = { ...metrics };
  const rev = num(out.revenue);
  const cor = num(out.costOfRevenue);
  if (num(out.grossProfit) === null && rev !== null && cor !== null) {
    out.grossProfit = derived(rev - cor, out.revenue.unit, "Revenue − Cost of revenue", period);
  }
  const ocf = num(out.operatingCashFlow);
  const capex = num(out.capex);
  if (num(out.freeCashFlow) === null) {
    out.freeCashFlow =
      ocf !== null && capex !== null
        ? derived(ocf - Math.abs(capex), out.operatingCashFlow.unit, "Operating cash flow − Capital expenditures", period)
        : na(out.operatingCashFlow.unit || out.revenue.unit, missing(out, ["operatingCashFlow", "capex"]), period);
  }
  return out;
}

/**
 * Ratios for one period. `prev` is the prior fiscal year (needed for growth
 * rates and average balances). Nothing is estimated: if an input is missing
 * the ratio is returned as unavailable with the missing inputs named.
 */
export function computeRatios(
  cur: Pick<FiscalPeriod, "periodEnd" | "label" | "metrics">,
  prev: Pick<FiscalPeriod, "periodEnd" | "label" | "metrics"> | null,
): Record<RatioKey, DataPoint> {
  const m = cur.metrics;
  const p = prev?.metrics ?? null;
  const currency = m.revenue.unit || m.netIncome.unit || "USD";
  const out = {} as Record<RatioKey, DataPoint>;

  const ratio = (key: RatioKey, unit: string, a: MetricKey, b: MetricKey, formula: string, allowNegativeDenominator = false) => {
    const x = num(m[a]);
    const y = num(m[b]);
    if (x === null || y === null) out[key] = na(unit, missing(m, [a, b]), cur);
    else if (y === 0 || (!allowNegativeDenominator && y < 0))
      out[key] = unavailable(unit, `Not meaningful: ${METRIC_META[b].label.toLowerCase()} is zero or negative.`, {
        periodEnd: cur.periodEnd,
        fiscalLabel: cur.label,
      });
    else out[key] = derived(x / y, unit, formula, cur);
  };

  const growth = (key: RatioKey, a: MetricKey, label: string) => {
    const x = num(m[a]);
    const y = p ? num(p[a]) : null;
    if (!prev) out[key] = unavailable("%", "Not calculated: no prior fiscal year in the dataset.", { periodEnd: cur.periodEnd, fiscalLabel: cur.label });
    else if (x === null || y === null) out[key] = na("%", [...missing(m, [a]), ...(y === null ? [`prior-year ${METRIC_META[a].label.toLowerCase()}`] : [])], cur);
    else if (y <= 0) out[key] = unavailable("%", `Not meaningful: prior-year ${METRIC_META[a].label.toLowerCase()} is zero or negative.`, { periodEnd: cur.periodEnd, fiscalLabel: cur.label });
    else out[key] = derived((x - y) / y, "%", `(${label} ${cur.label} − ${label} ${prev.label}) ÷ ${label} ${prev.label}`, cur);
  };

  growth("revenueGrowth", "revenue", "Revenue");
  ratio("grossMargin", "%", "grossProfit", "revenue", "Gross profit ÷ Revenue");
  ratio("operatingMargin", "%", "operatingIncome", "revenue", "Operating income ÷ Revenue");
  ratio("netMargin", "%", "netIncome", "revenue", "Net income ÷ Revenue");
  growth("epsGrowth", "epsDiluted", "Diluted EPS");
  ratio("fcfMargin", "%", "freeCashFlow", "revenue", "Free cash flow ÷ Revenue");
  ratio("debtToEquity", "x", "totalDebt", "equity", "Total debt ÷ Shareholders' equity");
  ratio("currentRatio", "x", "currentAssets", "currentLiabilities", "Current assets ÷ Current liabilities");

  const debt = num(m.totalDebt);
  const cash = num(m.cash);
  out.netDebt = debt !== null && cash !== null ? derived(debt - cash, currency, "Total debt − Cash and equivalents", cur) : na(currency, missing(m, ["totalDebt", "cash"]), cur);

  // Return on equity: average equity when the prior year is available.
  const ni = num(m.netIncome);
  const eq = num(m.equity);
  const prevEq = p ? num(p.equity) : null;
  if (ni === null || eq === null) out.roe = na("%", missing(m, ["netIncome", "equity"]), cur);
  else {
    const base = prevEq !== null ? (eq + prevEq) / 2 : eq;
    out.roe =
      base > 0
        ? derived(ni / base, "%", prevEq !== null ? `Net income ÷ Average shareholders' equity (${prev!.label}, ${cur.label})` : "Net income ÷ Year-end shareholders' equity", cur)
        : unavailable("%", "Not meaningful: shareholders' equity is zero or negative.", { periodEnd: cur.periodEnd, fiscalLabel: cur.label });
  }

  // ROIC = NOPAT ÷ invested capital (debt + equity).
  const op = num(m.operatingIncome);
  const tax = num(m.incomeTax);
  const pretax = num(m.pretaxIncome);
  if (op === null || tax === null || pretax === null || debt === null || eq === null) {
    out.roic = na("%", missing(m, ["operatingIncome", "incomeTax", "pretaxIncome", "totalDebt", "equity"]), cur);
  } else if (pretax <= 0) {
    out.roic = unavailable("%", "Not meaningful: pre-tax income is zero or negative, so an effective tax rate cannot be derived.", { periodEnd: cur.periodEnd, fiscalLabel: cur.label });
  } else {
    const rate = Math.min(Math.max(tax / pretax, 0), 0.5);
    const prevDebt = p ? num(p.totalDebt) : null;
    const capitalNow = debt + eq;
    const capital = prevDebt !== null && prevEq !== null ? (capitalNow + prevDebt + prevEq) / 2 : capitalNow;
    out.roic =
      capital > 0
        ? derived(
            (op * (1 - rate)) / capital,
            "%",
            `Operating income × (1 − effective tax rate ${(rate * 100).toFixed(1)}%) ÷ ${prevDebt !== null && prevEq !== null ? "average " : "year-end "}(Total debt + Shareholders' equity)`,
            cur,
            "Effective tax rate = Income tax expense ÷ Pre-tax income, bounded to 0–50%.",
          )
        : unavailable("%", "Not meaningful: invested capital is zero or negative.", { periodEnd: cur.periodEnd, fiscalLabel: cur.label });
  }

  for (const k of RATIO_KEYS) if (!out[k]) out[k] = unavailable("%", "Not calculated.");
  return out;
}

/**
 * Market-based valuation multiples. Only calculated when a share price is
 * supplied (entered by the user or from a connected quote provider).
 */
export function computeValuation(latest: FiscalPeriod | undefined, shares: DataPoint, price: PriceInput | null): Valuation {
  const keys: ValuationKey[] = ["marketCap", "enterpriseValue", "pe", "ps", "pb", "evEbitda"];
  const metrics = {} as Record<ValuationKey, DataPoint>;
  const notes: string[] = [];
  const fail = (reason: string) => {
    for (const k of keys) metrics[k] = unavailable(k === "marketCap" || k === "enterpriseValue" ? (price?.currency ?? "USD") : "x", reason);
    return { price, basisPeriod: latest?.label, metrics, notes };
  };
  if (!price) return fail("Data unavailable: no share price source is connected. Enter a share price to calculate market multiples.");
  if (!latest) return fail("Data unavailable: no fiscal period to value against.");
  const m = latest.metrics;
  const reportCurrency = m.revenue.unit || m.netIncome.unit;
  if (reportCurrency && price.currency !== reportCurrency) {
    return fail(`Not calculated: share price is in ${price.currency} but financial statements are reported in ${reportCurrency}. No currency conversion is applied.`);
  }
  const sh = num(shares);
  const stamp = { periodEnd: latest.periodEnd, fiscalLabel: latest.label };
  const priceDesc = `share price ${price.currency} ${price.price} (${price.status === "manual" ? "entered by you" : price.sourceName}, as of ${price.asOf})`;
  const mk = (value: number, unit: string, formula: string): DataPoint => ({ value, unit, status: "derived", formula, ...stamp, note: `Uses ${priceDesc}.` });

  const eps = num(m.epsDiluted);
  metrics.pe =
    eps !== null && eps > 0
      ? mk(price.price / eps, "x", `Share price ÷ Diluted EPS (${latest.label})`)
      : unavailable("x", eps === null ? "Not calculated: missing diluted EPS." : "Not meaningful: diluted EPS is zero or negative.", stamp);

  if (sh === null || sh <= 0) {
    const why = "Not calculated: shares outstanding unavailable.";
    for (const k of ["marketCap", "enterpriseValue", "ps", "pb", "evEbitda"] as const) metrics[k] = unavailable(k === "marketCap" || k === "enterpriseValue" ? price.currency : "x", why, stamp);
    return { price, basisPeriod: latest.label, metrics, notes };
  }
  const cap = price.price * sh;
  metrics.marketCap = mk(cap, price.currency, `Share price × Shares outstanding (${shares.note ?? shares.tag ?? "latest reported"})`);
  if (shares.periodEnd) notes.push(`Shares outstanding are as of ${shares.periodEnd}; the share count may have changed since.`);

  const rev = num(m.revenue);
  metrics.ps = rev !== null && rev > 0 ? mk(cap / rev, "x", `Market capitalization ÷ Revenue (${latest.label})`) : unavailable("x", "Not calculated: missing revenue.", stamp);
  const eq = num(m.equity);
  metrics.pb = eq !== null && eq > 0 ? mk(cap / eq, "x", `Market capitalization ÷ Shareholders' equity (${latest.label})`) : unavailable("x", eq === null ? "Not calculated: missing shareholders' equity." : "Not meaningful: equity is zero or negative.", stamp);

  const debt = num(m.totalDebt);
  const cash = num(m.cash);
  if (debt === null || cash === null) {
    metrics.enterpriseValue = unavailable(price.currency, `Not calculated: missing ${missing(m, ["totalDebt", "cash"]).join(", ")}.`, stamp);
    metrics.evEbitda = unavailable("x", "Not calculated: enterprise value unavailable.", stamp);
  } else {
    const ev = cap + debt - cash;
    metrics.enterpriseValue = mk(ev, price.currency, "Market capitalization + Total debt − Cash and equivalents");
    notes.push("Enterprise value here excludes minority interests, preferred equity and lease liabilities.");
    const op = num(m.operatingIncome);
    const da = num(m.depreciationAmortization);
    metrics.evEbitda =
      op !== null && da !== null && op + da > 0
        ? mk(ev / (op + da), "x", `Enterprise value ÷ (Operating income + Depreciation and amortization, ${latest.label})`)
        : unavailable("x", op === null || da === null ? `Not calculated: missing ${missing(m, ["operatingIncome", "depreciationAmortization"]).join(", ")}.` : "Not meaningful: EBITDA is zero or negative.", stamp);
  }
  notes.push("Multiples combine a current share price with trailing fiscal-year figures. They are not forward estimates.");
  return { price, basisPeriod: latest.label, metrics, notes };
}

/** Compound annual growth rate between the first and last available values. */
export function cagr(first: number | null, last: number | null, years: number): number | null {
  if (first === null || last === null || first <= 0 || last <= 0 || years <= 0) return null;
  return Math.pow(last / first, 1 / years) - 1;
}

const NEEDS_PRIOR_YEAR = new Set<RatioKey>(["revenueGrowth", "epsGrowth", "roe", "roic"]);

/** Re-computes every derived ratio and reports any stored value that disagrees. */
export function verifyRatios(periods: FiscalPeriod[]): { ok: boolean; mismatches: string[]; checked: number } {
  const mismatches: string[] = [];
  let checked = 0;
  periods.forEach((period, i) => {
    const fresh = computeRatios(period, i > 0 ? periods[i - 1] : null);
    for (const k of RATIO_KEYS) {
      // The first period shown was calculated against an earlier year that is not
      // displayed, so only its single-period ratios can be re-derived here.
      if (i === 0 && NEEDS_PRIOR_YEAR.has(k)) continue;
      const a = period.ratios[k]?.value ?? null;
      const b = fresh[k].value;
      if (a === null && b === null) continue;
      checked++;
      if (a === null || b === null || Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(b))) mismatches.push(`${METRIC_META[k].label} ${period.label}`);
    }
  });
  return { ok: mismatches.length === 0, mismatches, checked };
}
