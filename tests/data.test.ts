import { describe, expect, it } from "vitest";
import { cagr, computeRatios, computeValuation, verifyRatios } from "@/lib/data/calculations";
import { buildFinancialsFromManual } from "@/lib/data/providers/manual";
import { buildFinancialsFromFacts, extractSection, htmlToText, nameTokens } from "@/lib/data/providers/sec-edgar";
import { comparisonWarnings } from "@/lib/research/peers";
import { FIXTURE_FACTS } from "./fixtures/company-facts";

const identity = { id: "0000000001", origin: "sec" as const, name: "Fixture Corp (test data)", ticker: "FIXT", cik: "0000000001" };
const fin = buildFinancialsFromFacts(FIXTURE_FACTS, identity, [], { years: 2, retrievedAt: "2026-01-01T00:00:00.000Z" });
const [fy23, fy24] = fin.periods;

describe("SEC XBRL facts to fiscal periods", () => {
  it("keeps the requested number of fiscal years, oldest first", () => {
    expect(fin.periods.map((p) => p.label)).toEqual(["FY2023", "FY2024"]);
    expect(fin.currency).toBe("USD");
  });
  it("prefers the most recently filed value for a period (restatements)", () => {
    expect(fy23.metrics.revenue.value).toBe(1010);
    expect(fy23.metrics.revenue.filed).toBe("2025-02-20");
  });
  it("ignores facts that do not span a full fiscal year", () => {
    expect(fy24.metrics.revenue.value).toBe(1200);
  });
  it("records provenance on every reported value", () => {
    const r = fy24.metrics.revenue;
    expect(r).toMatchObject({ status: "reported", unit: "USD", periodEnd: "2024-12-31", form: "10-K", tag: "us-gaap:Revenues", sourceId: "sec-xbrl-0000000001" });
    expect(r.filingUrl).toContain("sec.gov/Archives/edgar/data/1/");
  });
  it("falls back across concepts so growth spans a taxonomy change", () => {
    // FY2022 revenue was tagged SalesRevenueNet; FY2023 growth must still be computed from it.
    expect(fy23.ratios.revenueGrowth.value).toBeCloseTo((1010 - 800) / 800, 10);
  });
  it("derives gross profit, free cash flow and total debt with formulas", () => {
    expect(fy24.metrics.grossProfit).toMatchObject({ value: 500, status: "derived", formula: "Revenue − Cost of revenue" });
    expect(fy24.metrics.freeCashFlow).toMatchObject({ value: 240, status: "derived" });
    expect(fy24.metrics.totalDebt).toMatchObject({ value: 400, status: "derived" });
    expect(fy24.metrics.totalDebt.formula).toContain("LongTermDebtNoncurrent");
  });
  it("marks metrics with no reported concept as unavailable, never zero", () => {
    expect(fy24.metrics.currentAssets).toMatchObject({ value: null, status: "unavailable" });
    expect(fy24.ratios.currentRatio.value).toBeNull();
    expect(fy24.ratios.currentRatio.note).toMatch(/missing current assets, current liabilities/);
    expect(fy23.metrics.operatingCashFlow.value).toBeNull();
    expect(fy23.metrics.freeCashFlow.value).toBeNull();
  });
  it("reads the cover-page share count", () => {
    expect(fin.sharesOutstanding).toMatchObject({ value: 1000, status: "reported", tag: "dei:EntityCommonStockSharesOutstanding" });
  });
});

describe("ratio calculations", () => {
  it("matches hand-calculated values", () => {
    const r = fy24.ratios;
    expect(r.revenueGrowth.value).toBeCloseTo(190 / 1010, 10);
    expect(r.grossMargin.value).toBeCloseTo(500 / 1200, 10);
    expect(r.operatingMargin.value).toBeCloseTo(0.25, 10);
    expect(r.netMargin.value).toBeCloseTo(0.2, 10);
    expect(r.epsGrowth.value).toBeCloseTo(0.6, 10);
    expect(r.fcfMargin.value).toBeCloseTo(0.2, 10);
    expect(r.debtToEquity.value).toBeCloseTo(400 / 1200, 10);
    expect(r.netDebt.value).toBe(-100);
    // ROE uses average equity when the prior year exists.
    expect(r.roe.value).toBeCloseTo(240 / 1100, 10);
    // ROIC: NOPAT 300 × (1 − 60/300) = 240; average capital (1600 + 1400) / 2 = 1500.
    expect(r.roic.value).toBeCloseTo(240 / 1500, 10);
  });
  it("states the formula and period for each ratio", () => {
    expect(fy24.ratios.netMargin).toMatchObject({ formula: "Net income ÷ Revenue", fiscalLabel: "FY2024", status: "derived", unit: "%" });
    expect(fy24.ratios.revenueGrowth.formula).toContain("FY2023");
  });
  it("does not calculate ratios with missing or non-meaningful inputs", () => {
    expect(fy23.ratios.roic.value).toBeNull();
    const negative = computeRatios({ ...fy24, metrics: { ...fy24.metrics, equity: { ...fy24.metrics.equity, value: -50 } } }, null);
    expect(negative.debtToEquity.value).toBeNull();
    expect(negative.roe.note).toMatch(/zero or negative/);
    expect(negative.revenueGrowth.note).toMatch(/no prior fiscal year/);
  });
  it("recalculation check passes for untouched data and catches tampering", () => {
    expect(verifyRatios(fin.periods)).toMatchObject({ ok: true });
    const tampered = structuredClone(fin.periods);
    tampered[1].ratios.netMargin.value = 0.99;
    expect(verifyRatios(tampered)).toMatchObject({ ok: false, mismatches: ["Net profit margin FY2024"] });
  });
  it("computes CAGR and rejects invalid inputs", () => {
    expect(cagr(100, 121, 2)).toBeCloseTo(0.1, 10);
    expect(cagr(-5, 100, 2)).toBeNull();
    expect(cagr(null, 100, 2)).toBeNull();
  });
});

describe("valuation", () => {
  it("is entirely unavailable without a share price", () => {
    const v = computeValuation(fy24, fin.sharesOutstanding, null);
    expect(Object.values(v.metrics).every((m) => m.value === null && m.status === "unavailable")).toBe(true);
    expect(v.metrics.pe.note).toMatch(/no share price source/);
  });
  it("calculates multiples from a supplied price and shows the method", () => {
    const v = computeValuation(fy24, fin.sharesOutstanding, { price: 6, currency: "USD", asOf: "2026-01-02", status: "manual", sourceName: "Entered manually" });
    expect(v.metrics.pe.value).toBeCloseTo(25, 10);
    expect(v.metrics.marketCap.value).toBe(6000);
    expect(v.metrics.ps.value).toBeCloseTo(5, 10);
    expect(v.metrics.pb.value).toBeCloseTo(5, 10);
    expect(v.metrics.enterpriseValue.value).toBe(5900);
    // No D&A reported in the fixture, so EV/EBITDA must not be estimated.
    expect(v.metrics.evEbitda.value).toBeNull();
    expect(v.metrics.pe.formula).toBe("Share price ÷ Diluted EPS (FY2024)");
    expect(v.metrics.pe.note).toContain("entered by you");
  });
  it("refuses to mix currencies", () => {
    const v = computeValuation(fy24, fin.sharesOutstanding, { price: 6, currency: "EUR", asOf: "2026-01-02", status: "manual", sourceName: "x" });
    expect(v.metrics.pe.value).toBeNull();
    expect(v.metrics.pe.note).toMatch(/No currency conversion/);
  });
});

describe("manual data adapter", () => {
  const manual = buildFinancialsFromManual({
    id: "manual-1", name: "Typed Co", currency: "EUR", scale: 1e6, sharesOutstanding: 50e6, updatedAt: "2026-01-01T00:00:00.000Z",
    years: [
      { fiscalYear: 2024, periodEnd: "2024-12-31", values: { revenue: 100, netIncome: 10 } },
      { fiscalYear: 2025, periodEnd: "2025-12-31", values: { revenue: 120, netIncome: 18, epsDiluted: 0.36 } },
    ],
  });
  it("labels every value as manual and applies the scale to money only", () => {
    const p = manual.periods[1];
    expect(p.metrics.revenue).toMatchObject({ value: 120e6, status: "manual", unit: "EUR" });
    expect(p.metrics.epsDiluted.value).toBe(0.36);
    expect(p.metrics.totalAssets.status).toBe("unavailable");
    expect(manual.sources[0].kind).toBe("manual");
    expect(manual.warnings[0]).toMatch(/entered manually/);
  });
  it("calculates ratios with the same formulas", () => {
    expect(manual.periods[1].ratios.revenueGrowth.value).toBeCloseTo(0.2, 10);
    expect(manual.periods[1].ratios.netMargin.value).toBeCloseTo(0.15, 10);
  });
});

describe("comparison warnings", () => {
  it("warns on mismatched fiscal periods and currencies", () => {
    const w = comparisonWarnings([{ name: "A", periodEnd: "2025-01-26", currency: "USD" }, { name: "B", periodEnd: "2025-12-27", currency: "EUR" }]);
    expect(w).toHaveLength(2);
    expect(w[0]).toMatch(/not aligned/);
    expect(w[1]).toMatch(/different currencies/);
  });
  it("stays quiet when periods align", () => {
    expect(comparisonWarnings([{ name: "A", periodEnd: "2025-12-31", currency: "USD" }, { name: "B", periodEnd: "2025-09-30", currency: "USD" }])).toEqual([]);
  });
});

describe("filing text helpers", () => {
  it("strips markup and entities", () => {
    expect(htmlToText("<p>Revenue&nbsp;grew</p><script>x()</script><div>R&amp;D</div>")).toBe("Revenue grew\nR&D");
  });
  it("skips the table of contents and returns the real section", () => {
    const body = "word ".repeat(600);
    const text = `Item 1. Business 3 Item 1A. Risk Factors 9\n\nItem 1. Business\n${body}\nItem 1A. Risk Factors\nrisks here`;
    const section = extractSection(text, /item\s*1\.?\s*business/, /item\s*1a\.?\s*risk\s*factors/, 100_000)!;
    expect(section.length).toBeGreaterThan(2500);
    expect(section.startsWith("Item 1. Business\nword")).toBe(true);
  });
  it("normalises company names for matching", () => {
    expect(nameTokens("NVIDIA CORP")).toEqual(["nvidia"]);
    expect(nameTokens("Apple Inc.")).toEqual(["apple"]);
  });
});
