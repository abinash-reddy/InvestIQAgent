import { type CompanyFinancials, type DataPoint, type Valuation, METRIC_KEYS, METRIC_META, RATIO_KEYS, VALUATION_KEYS } from "@/lib/data/types";
import type { PeerRow, ResearchReport } from "./types";
import { PEER_METRICS, PEER_RATIOS } from "./types";

/**
 * Plain-text renderings of the structured data. These are what Gemini sees,
 * so the model reads exactly the figures the report displays.
 */

function cell(dp: DataPoint | undefined, kind: string, scale: number): string {
  if (!dp || dp.value === null) return "unavailable";
  if (kind === "money") return (dp.value / scale).toLocaleString("en-US", { maximumFractionDigits: scale === 1 ? 0 : 1 });
  if (kind === "percent") return `${(dp.value * 100).toFixed(1)}%`;
  if (kind === "multiple") return `${dp.value.toFixed(2)}x`;
  if (kind === "shares") return (dp.value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 });
  return dp.value.toFixed(2);
}

export function pickScale(fin: CompanyFinancials): { scale: number; word: string } {
  const rev = Math.max(0, ...fin.periods.map((p) => Math.abs(p.metrics.revenue.value ?? p.metrics.totalAssets.value ?? 0)));
  return rev >= 1e9 ? { scale: 1e6, word: "millions" } : rev >= 1e6 ? { scale: 1e3, word: "thousands" } : { scale: 1, word: "units" };
}

export function financialsText(fin: CompanyFinancials): string {
  const id = fin.identity;
  const { scale, word } = pickScale(fin);
  const origin = id.origin === "sec" ? "SEC EDGAR XBRL facts from annual filings (historical, as reported)" : "figures entered manually by the user (unverified)";
  const lines: string[] = [
    `Company: ${id.name}${id.ticker ? ` (${id.ticker}${id.exchange ? `, ${id.exchange}` : ""})` : ""}`,
    `Industry classification: ${id.industry ?? "unavailable"}`,
    `Data origin: ${origin}. Retrieved ${fin.retrievedAt.slice(0, 10)}.`,
    `Reporting currency: ${fin.currency}. Money values in ${fin.currency} ${word}. Shares in millions.`,
  ];
  if (!fin.periods.length) {
    lines.push("NO FINANCIAL STATEMENT DATA IS AVAILABLE FOR THIS COMPANY.");
    return lines.join("\n");
  }
  lines.push("", `Metric | ${fin.periods.map((p) => `${p.label} (ended ${p.periodEnd})`).join(" | ")}`);
  for (const k of METRIC_KEYS) {
    const m = METRIC_META[k];
    const derived = fin.periods.some((p) => p.metrics[k].status === "derived") ? " [calculated]" : "";
    lines.push(`${m.label}${derived} | ${fin.periods.map((p) => cell(p.metrics[k], m.kind, scale)).join(" | ")}`);
  }
  lines.push("", "Calculated ratios (deterministic; formulas shown in the report)");
  for (const k of RATIO_KEYS) {
    const m = METRIC_META[k];
    lines.push(`${m.label} | ${fin.periods.map((p) => cell(p.ratios[k], m.kind, scale)).join(" | ")}`);
  }
  if (fin.warnings.length) lines.push("", "Data warnings:", ...fin.warnings.map((w) => `- ${w}`));
  return lines.join("\n");
}

export function valuationText(v: Valuation, fin: CompanyFinancials): string {
  const lines = ["Valuation inputs and multiples"];
  if (!v.price) {
    lines.push("Share price: unavailable (no price source connected and none entered). All market multiples are unavailable.");
    return lines.join("\n");
  }
  const { scale, word } = pickScale(fin);
  lines.push(`Share price: ${v.price.currency} ${v.price.price} as of ${v.price.asOf} (${v.price.status === "manual" ? "entered by the user, unverified" : v.price.sourceName}). Fiscal basis: ${v.basisPeriod ?? "n/a"}. Money in ${word}.`);
  for (const k of VALUATION_KEYS) {
    const dp = v.metrics[k];
    lines.push(`${METRIC_META[k].label}: ${dp.value === null ? `unavailable (${dp.note ?? "no data"})` : `${cell(dp, METRIC_META[k].kind, scale)}  [${dp.formula}]`}`);
  }
  lines.push("Historical valuation ranges: unavailable (no historical price source).", ...v.notes.map((n) => `Note: ${n}`));
  return lines.join("\n");
}

export function peersText(peers: PeerRow[]): string {
  const rows = peers.filter((p) => !p.error);
  if (rows.length < 2) return "Peer table: no peer data available.";
  const lines = ["Peer table (latest fiscal year for each company; money in millions of the stated currency)"];
  lines.push(`Company | Fiscal period | Currency | ${[...PEER_METRICS, ...PEER_RATIOS].map((k) => METRIC_META[k].label).join(" | ")}`);
  for (const p of rows) {
    lines.push(
      `${p.identity.name}${p.identity.ticker ? ` (${p.identity.ticker})` : ""}${p.origin === "subject" ? " [subject]" : ""} | ${p.periodLabel} ended ${p.periodEnd} | ${p.currency} | ${[...PEER_METRICS, ...PEER_RATIOS]
        .map((k) => cell(p.values[k], METRIC_META[k].kind, 1e6))
        .join(" | ")}`,
    );
  }
  return lines.join("\n");
}

/** Compact context for the chat assistant: data tables plus the AI sections already written. */
export function chatContext(report: ResearchReport): string {
  const ai = report.ai;
  const parts = [
    `Report generated ${report.createdAt.slice(0, 10)}. Objective: ${report.request.objective}`,
    financialsText(report.financials),
    valuationText(report.valuation, report.financials),
    peersText(report.peers),
    report.filing ? `Filing read: Form ${report.filing.form} filed ${report.filing.filed} (${report.filing.sections.join(", ")}).` : "No filing text was read for this report.",
  ];
  const insights = (title: string, items?: { text: string; basis: string; reference: string }[]) =>
    items?.length ? `${title}:\n${items.map((i) => `- (${i.basis}${i.reference ? `; ${i.reference}` : ""}) ${i.text}`).join("\n")}` : "";
  if (ai.business) {
    const b = ai.business;
    parts.push(
      `AI business analysis\nOverview: ${b.overview}`,
      insights("Business model", b.businessModel),
      insights("Revenue streams", b.revenueStreams),
      insights("Customer segments", b.customerSegments),
      insights("Competitive positioning", b.competitivePositioning),
      insights("Industry dynamics", b.industryDynamics),
      insights("Growth drivers", b.growthDrivers),
      insights("Strengths", b.strengths),
      insights("Weaknesses", b.weaknesses),
    );
  }
  if (ai.financial) {
    const f = ai.financial;
    parts.push(
      `AI financial analysis\nSummary: ${f.performanceSummary}`,
      insights("Revenue and profitability", f.revenueAndProfitability),
      insights("Balance sheet", f.balanceSheet),
      insights("Cash flow", f.cashFlow),
      `Valuation: ${f.valuation.summary}\nAssumptions: ${f.valuation.assumptions.join("; ") || "none"}\nUnavailable: ${f.valuation.unavailable.join("; ") || "none"}`,
    );
  }
  if (ai.risks) parts.push(`AI risk analysis:\n${ai.risks.risks.map((r) => `- [${r.category}; likelihood ${r.likelihood}; impact ${r.impact}; ${r.basis}] ${r.title}: ${r.description}`).join("\n")}`);
  if (ai.synthesis) {
    const s = ai.synthesis;
    parts.push(
      `Executive summary: ${s.executiveSummary}`,
      `Bull case:\n${s.bullCase.map((c) => `- ${c.title}: ${c.argument}`).join("\n")}`,
      `Bear case:\n${s.bearCase.map((c) => `- ${c.title}: ${c.argument}`).join("\n")}`,
      `Limitations:\n${s.limitations.map((l) => `- ${l}`).join("\n")}`,
    );
  }
  if (ai.status !== "complete") parts.push(`Note: AI analysis for this report is ${ai.status}. ${ai.errors.map((e) => e.message).join(" ")}`);
  return parts.filter(Boolean).join("\n\n");
}
