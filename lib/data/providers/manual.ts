import { computeRatios, deriveMetrics } from "../calculations";
import { type CompanyFinancials, type DataPoint, type FiscalPeriod, type ManualDataset, type MetricKey, METRIC_KEYS, METRIC_META, unavailable } from "../types";

/**
 * Manual-entry adapter: turns figures typed in by the user into the same
 * CompanyFinancials shape the SEC adapter produces. Every value is labelled
 * "manual" so it can never be mistaken for a filing-sourced figure.
 */
export function buildFinancialsFromManual(ds: ManualDataset): CompanyFinancials {
  const retrievedAt = ds.updatedAt;
  const sourceId = `manual-${ds.id}`;
  const years = [...ds.years].filter((y) => y.periodEnd).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const periods: FiscalPeriod[] = years.map((y) => {
    const label = `FY${y.fiscalYear}`;
    const metrics = {} as Record<MetricKey, DataPoint>;
    for (const key of METRIC_KEYS) {
      const kind = METRIC_META[key].kind;
      const unit = kind === "money" ? ds.currency : kind === "perShare" ? `${ds.currency}/share` : "shares";
      const raw = y.values[key];
      if (raw === null || raw === undefined || !Number.isFinite(raw)) {
        metrics[key] = unavailable(unit, "Data unavailable: not entered.", { periodEnd: y.periodEnd, fiscalLabel: label });
      } else {
        const value = kind === "perShare" ? raw : raw * ds.scale;
        metrics[key] = { value: key === "capex" ? Math.abs(value) : value, unit, status: "manual", periodEnd: y.periodEnd, fiscalLabel: label, sourceId, note: "Entered manually. Not verified against a filing." };
      }
    }
    return { label, fiscalYear: y.fiscalYear, periodEnd: y.periodEnd, metrics: deriveMetrics(metrics, { periodEnd: y.periodEnd, label }), ratios: {} as FiscalPeriod["ratios"] };
  });
  periods.forEach((p, i) => (p.ratios = computeRatios(p, i > 0 ? periods[i - 1] : null)));
  const latest = periods.at(-1);
  return {
    identity: { id: ds.id, origin: "manual", name: ds.name, ticker: ds.ticker || undefined, industry: ds.industry || undefined },
    currency: ds.currency,
    periods,
    sharesOutstanding:
      ds.sharesOutstanding && ds.sharesOutstanding > 0
        ? { value: ds.sharesOutstanding, unit: "shares", status: "manual", periodEnd: latest?.periodEnd, sourceId, note: "share count entered manually" }
        : unavailable("shares", "Data unavailable: shares outstanding not entered."),
    filings: [],
    sources: [{ id: sourceId, kind: "manual", name: `Manual entry: ${ds.name}`, retrievedAt, detail: ds.sourceNote ? `User note on origin: ${ds.sourceNote}` : "Figures typed in by the user. Not verified against a primary source." }],
    warnings: ["All figures in this dataset were entered manually and have not been verified against a primary source."],
    retrievedAt,
  };
}
