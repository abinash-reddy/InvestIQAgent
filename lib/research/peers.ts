import type { CompanyFinancials, DataPoint } from "@/lib/data/types";
import { unavailable } from "@/lib/data/types";
import { PEER_METRICS, PEER_RATIOS, type PeerRow } from "./types";

/** Reduces a company's financials to its latest fiscal year for side-by-side comparison. */
export function toPeerRow(fin: CompanyFinancials, origin: PeerRow["origin"], rationale?: string): PeerRow {
  const latest = fin.periods.at(-1);
  const values: Record<string, DataPoint> = {};
  for (const k of PEER_METRICS) values[k] = latest?.metrics[k] ?? unavailable(fin.currency, "Data unavailable.");
  for (const k of PEER_RATIOS) values[k] = latest?.ratios[k] ?? unavailable("%", "Data unavailable.");
  return {
    identity: fin.identity,
    currency: fin.currency,
    periodLabel: latest?.label,
    periodEnd: latest?.periodEnd,
    values,
    sourceUrl: fin.sources[0]?.url,
    retrievedAt: fin.retrievedAt,
    origin,
    rationale,
    error: latest ? undefined : "No annual financial data available from SEC EDGAR.",
  };
}

/** Warnings that must accompany any comparison across companies. */
export function comparisonWarnings(rows: { name: string; periodEnd?: string; currency: string }[]): string[] {
  const ok = rows.filter((r) => r.periodEnd);
  const warnings: string[] = [];
  if (ok.length > 1) {
    const times = ok.map((r) => Date.parse(r.periodEnd!));
    const spread = (Math.max(...times) - Math.min(...times)) / 86_400_000;
    if (spread > 120) {
      warnings.push(
        `Reporting periods are not aligned: latest fiscal years end between ${ok.reduce((a, r) => (r.periodEnd! < a ? r.periodEnd! : a), ok[0].periodEnd!)} and ${ok.reduce((a, r) => (r.periodEnd! > a ? r.periodEnd! : a), ok[0].periodEnd!)} (${Math.round(spread)} days apart). Figures cover different twelve-month windows.`,
      );
    }
    const currencies = [...new Set(ok.map((r) => r.currency))];
    if (currencies.length > 1) warnings.push(`Companies report in different currencies (${currencies.join(", ")}). Absolute amounts are not converted and are not directly comparable; compare ratios instead.`);
  }
  return warnings;
}
