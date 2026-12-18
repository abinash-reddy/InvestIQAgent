import { verifyRatios } from "@/lib/data/calculations";
import { type CompanyFinancials, type SourceRef, type Valuation, METRIC_KEYS, RATIO_KEYS, VALUATION_KEYS } from "@/lib/data/types";
import type { CheckResult, PeerRow, ResearchReport } from "@/lib/research/types";
import { DISCLAIMER } from "./prompts";
import type { Insight } from "./schemas";

/**
 * Final assembly of the research report, plus deterministic quality checks
 * that run regardless of whether the AI review stage succeeded.
 */

type Ai = ResearchReport["ai"];

function collectAiText(ai: Ai): { section: string; text: string }[] {
  const out: { section: string; text: string }[] = [];
  const push = (section: string, ...texts: (string | undefined)[]) => texts.forEach((t) => t && out.push({ section, text: t }));
  const ins = (section: string, items?: Insight[]) => items?.forEach((i) => push(section, i.text));
  const b = ai.business;
  if (b) {
    push("Business", b.overview);
    [b.businessModel, b.revenueStreams, b.customerSegments, b.competitivePositioning, b.industryDynamics, b.growthDrivers, b.strengths, b.weaknesses].forEach((l) => ins("Business", l));
  }
  const f = ai.financial;
  if (f) {
    push("Financial", f.performanceSummary, f.valuation.summary);
    [f.revenueAndProfitability, f.balanceSheet, f.cashFlow, f.valuation.points].forEach((l) => ins("Financial", l));
  }
  ai.risks?.risks.forEach((r) => push("Risk", r.description));
  const s = ai.synthesis;
  if (s) {
    push("Summary", s.executiveSummary, s.competitiveComparison, ...s.keyTakeaways);
    s.bullCase.forEach((c) => push("Bull case", c.argument));
    s.bearCase.forEach((c) => push("Bear case", c.argument));
    ins("Growth", s.growthOpportunities);
  }
  return out;
}

function allInsights(ai: Ai): Insight[] {
  const b = ai.business;
  const f = ai.financial;
  return [
    ...(b ? [b.businessModel, b.revenueStreams, b.customerSegments, b.competitivePositioning, b.industryDynamics, b.growthDrivers, b.strengths, b.weaknesses].flat() : []),
    ...(f ? [f.revenueAndProfitability, f.balanceSheet, f.cashFlow, f.valuation.points].flat() : []),
    ...(ai.synthesis?.growthOpportunities ?? []),
  ];
}

/** Every number the structured data contains, in the scales prose usually uses. */
function knownNumbers(fin: CompanyFinancials, valuation: Valuation, peers: PeerRow[]): number[] {
  const out: number[] = [];
  const add = (v: number | null | undefined, unit: string) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return;
    const a = Math.abs(v);
    if (unit === "%") out.push(a * 100);
    else if (unit === "x" || unit.includes("/share")) out.push(a);
    else out.push(a, a / 1e3, a / 1e6, a / 1e9, a / 1e12);
  };
  for (const p of fin.periods) {
    for (const k of METRIC_KEYS) add(p.metrics[k].value, p.metrics[k].unit);
    for (const k of RATIO_KEYS) add(p.ratios[k].value, p.ratios[k].unit);
  }
  for (const k of VALUATION_KEYS) add(valuation.metrics[k].value, valuation.metrics[k].unit);
  if (valuation.price) out.push(valuation.price.price);
  add(fin.sharesOutstanding.value, "shares");
  for (const peer of peers) for (const dp of Object.values(peer.values)) add(dp.value, dp.unit);
  // Differences between consecutive periods are legitimate to quote (e.g. "margin rose 3.2 points").
  for (let i = 1; i < fin.periods.length; i++) {
    for (const k of RATIO_KEYS) {
      const a = fin.periods[i].ratios[k];
      const b = fin.periods[i - 1].ratios[k];
      if (a.value !== null && b.value !== null && a.unit === "%") out.push(Math.abs(a.value - b.value) * 100);
    }
    for (const k of METRIC_KEYS) {
      const a = fin.periods[i].metrics[k].value;
      const b = fin.periods[i - 1].metrics[k].value;
      if (a !== null && b !== null) {
        const d = Math.abs(a - b);
        out.push(d / 1e6, d / 1e9);
        if (b !== 0) out.push(Math.abs((a - b) / b) * 100);
      }
    }
  }
  return out.filter((n) => n > 0);
}

/** Finds money and percentage figures in AI prose that match nothing in the structured data. */
export function findUnmatchedFigures(texts: { section: string; text: string }[], known: number[]): { section: string; figure: string }[] {
  const unmatched: { section: string; figure: string }[] = [];
  const re = /(?:[$€£¥]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:trillion|billion|million|thousand|[TBMK])\b)?)|(?:\d[\d,]*(?:\.\d+)?\s?(?:%|percent|percentage points?|x\b|×|trillion|billion|million))/gi;
  const matches = (n: number) => known.some((k) => Math.abs(k - n) <= Math.max(0.06, k * 0.012));
  for (const { section, text } of texts) {
    for (const m of text.matchAll(re)) {
      const raw = m[0];
      const n = Number(raw.replace(/[^0-9.]/g, ""));
      if (!Number.isFinite(n) || n === 0) continue;
      if (!matches(n)) unmatched.push({ section, figure: raw.trim() });
    }
  }
  return unmatched;
}

const ADVICE = /\b(strong buy|buy rating|sell rating|we recommend (buying|selling)|should (buy|sell)|price target of|target price of|guaranteed? returns?|will (double|triple))\b/i;

export function runChecks(fin: CompanyFinancials, valuation: Valuation, peers: PeerRow[], ai: Ai, hasFiling: boolean): CheckResult[] {
  const checks: CheckResult[] = [];

  const v = verifyRatios(fin.periods);
  checks.push(
    fin.periods.length
      ? { id: "calc", label: "Calculations", status: v.ok ? "pass" : "warn", detail: v.ok ? `${v.checked} ratios recalculated from their inputs; all match.` : `Recalculation disagreed for: ${v.mismatches.join(", ")}.` }
      : { id: "calc", label: "Calculations", status: "info", detail: "No financial statement data, so no ratios were calculated." },
  );

  let reported = 0, derived = 0, manual = 0, missing = 0;
  for (const p of fin.periods)
    for (const k of METRIC_KEYS) {
      const s = p.metrics[k].status;
      if (s === "reported") reported++;
      else if (s === "derived") derived++;
      else if (s === "manual") manual++;
      else missing++;
    }
  const total = reported + derived + manual + missing;
  checks.push({
    id: "coverage",
    label: "Data coverage",
    status: total === 0 || missing / total > 0.25 ? "warn" : "pass",
    detail: total ? `${total} metric values: ${reported} reported in filings, ${derived} calculated, ${manual} entered manually, ${missing} unavailable.` : "No metric values could be sourced.",
  });

  const subject = peers.find((p) => p.origin === "subject");
  const off = peers.filter((p) => p.origin !== "subject" && !p.error && subject?.periodEnd && p.periodEnd && Math.abs(Date.parse(p.periodEnd) - Date.parse(subject.periodEnd)) > 120 * 86_400_000);
  const fx = peers.filter((p) => !p.error && subject && p.currency !== subject.currency);
  if (peers.length > 1) {
    checks.push({
      id: "periods",
      label: "Reporting period consistency",
      status: off.length || fx.length ? "warn" : "pass",
      detail:
        off.length || fx.length
          ? [off.length && `Fiscal year ends differ by more than four months for: ${off.map((p) => p.identity.name.replace(/\.$/, "")).join(", ")}.`, fx.length && `Different reporting currency: ${fx.map((p) => `${p.identity.name} (${p.currency})`).join(", ")}.`].filter(Boolean).join(" ")
          : "Peer figures all come from fiscal years ending within four months of the subject company's.",
    });
  }

  if (ai.status !== "unavailable") {
    const insights = allInsights(ai);
    const uncited = insights.filter((i) => i.basis !== "ai_interpretation" && !i.reference.trim()).length;
    const filingClaims = insights.filter((i) => i.basis === "filing").length + (ai.risks?.risks.filter((r) => r.basis === "filing").length ?? 0);
    checks.push({
      id: "citations",
      label: "Citations on AI statements",
      status: uncited || (filingClaims && !hasFiling) ? "warn" : "pass",
      detail:
        filingClaims && !hasFiling
          ? `${filingClaims} statements claim a filing as their basis, but no filing text was retrieved. Treat them as AI interpretation.`
          : uncited
            ? `${uncited} of ${insights.length} statements are marked as sourced but carry no reference.`
            : `${insights.length} statements checked; every statement marked as sourced carries a reference.`,
    });

    const texts = collectAiText(ai);
    const unmatched = findUnmatchedFigures(texts, knownNumbers(fin, valuation, peers));
    const sample = [...new Set(unmatched.map((u) => `${u.figure} (${u.section})`))].slice(0, 8);
    checks.push({
      id: "figures",
      label: "Figures in AI text",
      status: unmatched.length ? "warn" : "pass",
      detail: unmatched.length
        ? `${unmatched.length} figure${unmatched.length === 1 ? "" : "s"} in the AI text could not be matched to the structured data: ${sample.join(", ")}. ${hasFiling ? "They may come from the filing text; verify them there." : "Verify them against a primary source."}`
        : "Every money and percentage figure in the AI text matches a value in the structured data.",
    });

    const advice = texts.filter((t) => ADVICE.test(t.text));
    checks.push({
      id: "advice",
      label: "No advice or price targets",
      status: advice.length ? "warn" : "pass",
      detail: advice.length ? `Wording that reads as a recommendation or target was found in: ${[...new Set(advice.map((a) => a.section))].join(", ")}. Disregard it; this tool does not give advice.` : "No buy or sell recommendations, price targets or return promises were found.",
    });
  }
  return checks;
}

export function mergeSources(...lists: (SourceRef | undefined | null)[][]): SourceRef[] {
  const seen = new Map<string, SourceRef>();
  for (const list of lists) for (const s of list) if (s && !seen.has(s.id)) seen.set(s.id, s);
  return [...seen.values()];
}

export function assembleReport(parts: Omit<ResearchReport, "checks" | "disclaimer" | "id" | "createdAt">): ResearchReport {
  const hasFiling = Boolean(parts.filing);
  return {
    ...parts,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    checks: runChecks(parts.financials, parts.valuation, parts.peers, parts.ai, hasFiling),
    disclaimer: DISCLAIMER,
  };
}
