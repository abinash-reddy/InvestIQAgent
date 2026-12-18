"use client";

import { type DataPoint, METRIC_KEYS, METRIC_META, RATIO_KEYS, VALUATION_KEYS } from "@/lib/data/types";
import { STATUS_LABEL, formatDate, formatPoint } from "@/lib/format";
import { PEER_METRICS, PEER_RATIOS, type ResearchReport } from "@/lib/research/types";

export function download(filename: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const fileStem = (r: ResearchReport) => `InvestIQ_${(r.company.ticker || r.company.name).replace(/[^A-Za-z0-9]+/g, "-")}_${r.createdAt.slice(0, 10)}`;

export function exportJson(report: ResearchReport) {
  download(`${fileStem(report)}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), format: "investiq-research/1", report }, null, 2), "application/json");
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per metric per period, with full provenance columns. */
export function buildCsv(report: ResearchReport): string {
  const header = ["company", "ticker", "metric", "category", "fiscal_period", "period_end", "value", "unit", "status", "source", "source_url", "xbrl_concept", "form", "filed", "formula", "note", "retrieved_at"];
  const lines = [header.join(",")];
  const sources = new Map(report.sources.map((s) => [s.id, s]));
  const row = (key: string, category: string, dp: DataPoint) => {
    const src = dp.sourceId ? sources.get(dp.sourceId) : undefined;
    lines.push(
      [
        report.company.name,
        report.company.ticker ?? "",
        METRIC_META[key as keyof typeof METRIC_META].label,
        category,
        dp.fiscalLabel ?? "",
        dp.periodEnd ?? "",
        dp.value ?? "",
        dp.unit,
        STATUS_LABEL[dp.status],
        dp.status === "derived" ? "Calculated by InvestIQ AI from the inputs in the formula" : (src?.name ?? ""),
        dp.filingUrl ?? src?.url ?? "",
        dp.tag ?? "",
        dp.form ?? "",
        dp.filed ?? "",
        dp.formula ?? "",
        dp.note ?? "",
        src?.retrievedAt ?? report.financials.retrievedAt,
      ]
        .map(csvCell)
        .join(","),
    );
  };
  for (const p of report.financials.periods) {
    for (const k of METRIC_KEYS) row(k, METRIC_META[k].statement, p.metrics[k]);
    for (const k of RATIO_KEYS) row(k, "ratio", p.ratios[k]);
  }
  for (const k of VALUATION_KEYS) row(k, "valuation", report.valuation.metrics[k]);
  return lines.join("\r\n");
}

export function exportCsv(report: ResearchReport) {
  download(`${fileStem(report)}_metrics.csv`, `\uFEFF${buildCsv(report)}`, "text/csv;charset=utf-8");
}

/** jsPDF's built-in fonts are Latin-1 only, so typographic characters are mapped to plain ones. */
const clean = (s: string) =>
  s
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/\u00d7/g, "x")
    .replace(/\u00f7/g, "/")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u20ac/g, "EUR ")
    .replace(/\u20b9/g, "INR ")
    .replace(/\u00a5/g, "JPY ")
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, "");

const BASIS: Record<string, string> = { filing: "From filing", reported_data: "From reported data", ai_interpretation: "AI interpretation" };

export async function exportPdf(report: ResearchReport) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  const NAVY: [number, number, number] = [11, 23, 48];
  const BLUE: [number, number, number] = [31, 90, 224];
  const GREY: [number, number, number] = [90, 102, 124];
  let y = M;

  const need = (h: number) => {
    if (y + h > H - 56) {
      doc.addPage();
      y = M;
    }
  };
  const text = (s: string, size = 10, color = NAVY, style: "normal" | "bold" | "italic" = "normal", indent = 0) => {
    doc.setFont("helvetica", style).setFontSize(size).setTextColor(...color);
    const lines = doc.splitTextToSize(clean(s), W - 2 * M - indent) as string[];
    for (const line of lines) {
      need(size * 1.45);
      doc.text(line, M + indent, y + size);
      y += size * 1.45;
    }
  };
  const gap = (h = 8) => (y += h);
  const heading = (s: string) => {
    need(46);
    gap(14);
    doc.setFont("times", "bold").setFontSize(15).setTextColor(...NAVY);
    doc.text(clean(s), M, y + 15);
    y += 22;
    doc.setDrawColor(...BLUE).setLineWidth(1.2).line(M, y, M + 36, y);
    gap(10);
  };
  const sub = (s: string) => {
    need(30);
    gap(6);
    text(s, 10.5, NAVY, "bold");
    gap(2);
  };
  const bullets = (items: { text: string; tag?: string }[]) => {
    for (const it of items) {
      need(14);
      doc.setFillColor(...BLUE).circle(M + 3, y + 7, 1.4, "F");
      text(it.text + (it.tag ? `  [${it.tag}]` : ""), 9.5, NAVY, "normal", 12);
      gap(2);
    }
  };
  const table = (head: string[], body: string[][], opts: { widths?: Record<number, number>; fontSize?: number } = {}) => {
    autoTable(doc, {
      startY: y,
      head: [head.map(clean)],
      body: body.map((r) => r.map(clean)),
      margin: { left: M, right: M, bottom: 56 },
      styles: { font: "helvetica", fontSize: opts.fontSize ?? 8, cellPadding: 4, textColor: NAVY, lineColor: [216, 223, 234], lineWidth: 0.4, overflow: "linebreak" },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [245, 247, 251] },
      columnStyles: Object.fromEntries(Object.entries(opts.widths ?? {}).map(([k, v]) => [k, { cellWidth: v }])),
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  };

  const { company, financials: fin, ai } = report;
  const latest = fin.periods.at(-1);

  // Cover block
  doc.setFillColor(...NAVY).rect(0, 0, W, 132, "F");
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(160, 190, 255).text("InvestIQ AI  |  Investment research report", M, 40);
  doc.setFont("times", "bold").setFontSize(26).setTextColor(255, 255, 255).text(clean(company.name).slice(0, 48), M, 76);
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(200, 212, 235);
  doc.text(clean([company.ticker && `${company.ticker}${company.exchange ? ` (${company.exchange})` : ""}`, company.industry, `Generated ${formatDate(report.createdAt)}`].filter(Boolean).join("   |   ")), M, 98);
  doc.text(clean(`Depth: ${report.request.depth}   |   AI analysis: ${ai.status}${ai.model ? ` (${ai.model})` : ""}   |   Data: ${company.origin === "sec" ? "SEC EDGAR filings" : "manual entry"}`), M, 114);
  y = 150;
  text(report.disclaimer, 8, GREY, "italic");
  gap(4);
  text(`Objective: ${report.request.objective}`, 9.5, NAVY);

  heading("1. Executive summary");
  if (ai.synthesis) {
    text(ai.synthesis.executiveSummary, 10);
    gap(4);
    bullets(ai.synthesis.keyTakeaways.map((t) => ({ text: t })));
    text("AI-generated summary. Verify against primary sources.", 8, GREY, "italic");
  } else text(`AI analysis is ${ai.status}. ${ai.errors.map((e) => e.message).join(" ")}`, 10, GREY);

  heading("2. Company overview");
  table(
    ["Field", "Value"],
    [
      ["Legal name", company.name],
      ["Ticker and exchange", [company.ticker, company.exchange].filter(Boolean).join(", ") || "Data unavailable"],
      ["Industry classification", company.industry ?? "Data unavailable"],
      ["Headquarters", company.location ?? "Data unavailable"],
      ["Fiscal year end (month-day)", company.fiscalYearEnd ?? "Data unavailable"],
      ["SEC CIK", company.cik ?? "Not applicable"],
      ["Identification", report.identificationNote],
    ],
    { widths: { 0: 150 } },
  );
  if (ai.business) text(ai.business.overview, 10);

  const insightSection = (title: string, groups: [string, { text: string; basis: string; reference: string }[] | undefined][]) => {
    const present = groups.filter(([, items]) => items?.length);
    if (!present.length) return;
    heading(title);
    for (const [label, items] of present) {
      sub(label);
      bullets(items!.map((i) => ({ text: i.text, tag: `${BASIS[i.basis]}${i.reference ? `: ${i.reference}` : ""}` })));
    }
  };
  if (ai.business) {
    const b = ai.business;
    insightSection("3. Business model", [["Business model", b.businessModel], ["Revenue streams", b.revenueStreams], ["Customer segments", b.customerSegments], ["Strengths", b.strengths], ["Weaknesses", b.weaknesses]]);
    insightSection("4. Industry analysis", [["Industry dynamics", b.industryDynamics], ["Competitive positioning", b.competitivePositioning]]);
  }

  heading("5. Financial performance and key metrics");
  if (fin.periods.length) {
    if (ai.financial) {
      text(ai.financial.performanceSummary, 10);
      gap(6);
    }
    const cols = fin.periods.slice(-6);
    text(`Reported in ${fin.currency}. Source: ${company.origin === "sec" ? "SEC EDGAR XBRL facts from annual filings" : "manual entry (unverified)"}, retrieved ${formatDate(fin.retrievedAt)}.`, 8.5, GREY);
    gap(4);
    table(["Metric", ...cols.map((p) => `${p.label}\n(${p.periodEnd})`)], METRIC_KEYS.map((k) => [METRIC_META[k].label, ...cols.map((p) => formatPoint(p.metrics[k], METRIC_META[k].kind))]), { widths: { 0: 130 }, fontSize: 7.5 });
    sub("Calculated ratios");
    table(
      ["Ratio", ...cols.map((p) => p.label), "Formula"],
      RATIO_KEYS.map((k) => [METRIC_META[k].label, ...cols.map((p) => formatPoint(p.ratios[k], METRIC_META[k].kind)), latest?.ratios[k].formula ?? latest?.ratios[k].note ?? ""]),
      { widths: { 0: 96, [cols.length + 1]: 150 }, fontSize: 7.5 },
    );
    if (ai.financial) {
      const f = ai.financial;
      insightSection("6 to 8. Revenue, balance sheet and cash flow analysis", [["Revenue and profitability trends", f.revenueAndProfitability], ["Balance sheet", f.balanceSheet], ["Cash flow", f.cashFlow]]);
    }
  } else text("Data unavailable: no financial statement data could be sourced for this company.", 10, GREY);

  heading("9. Valuation analysis");
  const v = report.valuation;
  text(v.price ? `Share price ${v.price.currency} ${v.price.price} as of ${v.price.asOf} (${v.price.status === "manual" ? "entered manually, unverified" : v.price.sourceName}). Fiscal basis: ${v.basisPeriod}.` : "Data unavailable: no share price source is connected and no price was entered, so market multiples were not calculated.", 9.5);
  gap(4);
  table(["Multiple", "Value", "Formula or reason"], VALUATION_KEYS.map((k) => [METRIC_META[k].label, formatPoint(v.metrics[k], METRIC_META[k].kind), v.metrics[k].formula ?? v.metrics[k].note ?? ""]), { widths: { 0: 130, 1: 90 } });
  if (ai.financial) {
    text(ai.financial.valuation.summary, 10);
    if (ai.financial.valuation.assumptions.length) {
      sub("Assumptions");
      bullets(ai.financial.valuation.assumptions.map((t) => ({ text: t })));
    }
  }
  text("No target price is produced by this tool.", 8.5, GREY, "italic");

  const peers = report.peers.filter((p) => !p.error);
  if (peers.length > 1) {
    heading("10. Competitor comparison");
    report.peerWarnings.forEach((w) => text(`Warning: ${w}`, 9, [154, 98, 0]));
    gap(4);
    const keys = [...PEER_METRICS, ...PEER_RATIOS];
    table(["Company", "Period", ...keys.map((k) => METRIC_META[k].label)], peers.map((p) => [`${p.identity.name}${p.identity.ticker ? ` (${p.identity.ticker})` : ""}`, `${p.periodLabel}\n${p.periodEnd}`, ...keys.map((k) => formatPoint(p.values[k], METRIC_META[k].kind))]), { fontSize: 6.5, widths: { 0: 84 } });
    if (ai.synthesis?.competitiveComparison) text(ai.synthesis.competitiveComparison, 10);
  }

  if (ai.business || ai.synthesis) insightSection("11. Growth opportunities", [["Growth drivers", ai.business?.growthDrivers], ["Opportunities", ai.synthesis?.growthOpportunities]]);

  if (ai.risks?.risks.length) {
    heading("12. Risk assessment");
    table(["Category", "Risk", "Likelihood", "Impact", "Basis"], ai.risks.risks.map((r) => [r.category, `${r.title}: ${r.description}`, r.likelihood, r.impact, BASIS[r.basis]]), { widths: { 0: 62, 2: 54, 3: 46, 4: 70 } });
    text("Likelihood and impact ratings are AI opinion.", 8.5, GREY, "italic");
  }
  if (ai.synthesis) {
    heading("13. Bull case");
    bullets(ai.synthesis.bullCase.map((c) => ({ text: `${c.title}. ${c.argument}` })));
    heading("14. Bear case");
    bullets(ai.synthesis.bearCase.map((c) => ({ text: `${c.title}. ${c.argument}` })));
  }

  heading("16. Research limitations and quality checks");
  bullets([...(ai.synthesis?.limitations ?? []), ...fin.warnings, ...ai.errors.map((e) => `AI stage "${e.stage}" did not complete: ${e.message}`)].map((t) => ({ text: t })));
  gap(4);
  table(["Check", "Result", "Detail"], report.checks.map((c) => [c.label, c.status === "pass" ? "Passed" : c.status === "warn" ? "Review" : "Note", c.detail]), { widths: { 0: 120, 1: 50 } });
  if (ai.review?.issues.length) {
    sub("AI reviewer findings");
    table(["Type", "Severity", "Section", "Finding"], ai.review.issues.map((i) => [i.type.replace(/_/g, " "), i.severity, i.section, `${i.description} ${i.suggestion}`]), { widths: { 0: 80, 1: 50, 2: 70 } });
  }

  heading("17. Sources and references");
  table(["Source", "Link", "Retrieved"], report.sources.map((s) => [`${s.name}${s.detail ? `\n${s.detail}` : ""}`, s.url ?? "No link (user-provided)", formatDate(s.retrievedAt)]), { widths: { 2: 64, 1: 200 }, fontSize: 7.5 });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(216, 223, 234).setLineWidth(0.5).line(M, H - 40, W - M, H - 40);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...GREY);
    doc.text(clean(`InvestIQ AI research report: ${company.name}. Informational and educational only. Not financial advice.`), M, H - 28);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 28, { align: "right" });
  }
  doc.save(`${fileStem(report)}.pdf`);
}
