import { type DataPoint, type MetricKind, METRIC_META } from "@/lib/data/types";

const CURRENCY_SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", CNY: "CN¥", INR: "₹", CAD: "CA$", AUD: "A$", CHF: "CHF ", KRW: "₩", TWD: "NT$", HKD: "HK$" };
export const currencySymbol = (code: string) => CURRENCY_SYMBOL[code] ?? `${code} `;

const trim = (n: number, digits: number) => n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits });

/** 130497000000 → "$130.5B" */
export function formatMoney(value: number, currency = "USD", digits = 1): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  const sym = currencySymbol(currency);
  if (abs >= 1e12) return `${sign}${sym}${trim(abs / 1e12, 2)}T`;
  if (abs >= 1e9) return `${sign}${sym}${trim(abs / 1e9, digits)}B`;
  if (abs >= 1e6) return `${sign}${sym}${trim(abs / 1e6, digits)}M`;
  if (abs >= 1e3) return `${sign}${sym}${trim(abs / 1e3, digits)}K`;
  return `${sign}${sym}${trim(abs, 2)}`;
}

export function formatCount(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${trim(value / 1e9, 2)}B`;
  if (abs >= 1e6) return `${trim(value / 1e6, 1)}M`;
  return trim(value, 0);
}

export const formatPercent = (ratio: number, digits = 1) => `${ratio < 0 ? "−" : ""}${Math.abs(ratio * 100).toFixed(digits)}%`;
export const formatMultiple = (v: number) => `${v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)}×`;

export function kindOf(key: string): MetricKind {
  return (METRIC_META as Record<string, { kind: MetricKind }>)[key]?.kind ?? "money";
}

/** Formats a data point for display. Missing values are always spelled out. */
export function formatPoint(dp: DataPoint | undefined, kind: MetricKind): string {
  if (!dp || dp.value === null) return "Data unavailable";
  const v = dp.value;
  switch (kind) {
    case "money":
      return formatMoney(v, dp.unit.slice(0, 3));
    case "perShare":
      return `${v < 0 ? "−" : ""}${currencySymbol(dp.unit.slice(0, 3))}${Math.abs(v).toFixed(2)}`;
    case "shares":
      return formatCount(v);
    case "percent":
      return formatPercent(v);
    case "multiple":
      return formatMultiple(v);
  }
}

export function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function formatDateTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return formatDate(iso);
}

export const STATUS_LABEL: Record<DataPoint["status"], string> = {
  reported: "Reported (historical)",
  derived: "Calculated",
  manual: "Entered manually",
  delayed: "Delayed market data",
  unavailable: "Data unavailable",
};
