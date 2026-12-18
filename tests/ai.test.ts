import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { FIXTURE_FACTS } from "./fixtures/company-facts";

/**
 * AI layer tests. The Gemini SDK and the SEC network calls are replaced with
 * mocks (test fixtures only), so these tests exercise our orchestration,
 * validation and failure handling without calling any external service.
 */

const h = vi.hoisted(() => ({ generateContent: vi.fn(), search: vi.fn() }));

vi.mock("@google/genai", () => {
  class ApiError extends Error {
    status: number;
    constructor(o: { message: string; status: number }) {
      super(o.message);
      this.status = o.status;
    }
  }
  class GoogleGenAI {
    models = { generateContent: h.generateContent };
  }
  return { ApiError, GoogleGenAI };
});

vi.mock("@/lib/data/providers/sec-edgar", async (orig) => {
  const actual = await orig<typeof import("@/lib/data/providers/sec-edgar")>();
  const identity = { id: "0000000001", origin: "sec" as const, name: "Fixture Corp", ticker: "FIXT", cik: "0000000001" };
  return {
    ...actual,
    searchCompanies: h.search,
    findByCik: vi.fn(async () => ({ id: "0000000001", cik: "0000000001", name: "Fixture Corp", ticker: "FIXT" })),
    getFinancials: vi.fn(async (_cik: string, years: number) => actual.buildFinancialsFromFacts(FIXTURE_FACTS, identity, [], { years, retrievedAt: "2026-01-01T00:00:00.000Z" })),
    getFilingExcerpts: vi.fn(async () => null),
  };
});

import { ApiError } from "@google/genai";
import { parseSegments } from "@/lib/ai/chat";
import { GeminiError, generateJson } from "@/lib/ai/gemini";
import { findUnmatchedFigures } from "@/lib/ai/report-generator";
import { runResearch } from "@/lib/ai/research-agent";
import { researchRequestSchema } from "@/lib/ai/schemas";
import { quoteAppears, selectPages } from "@/lib/documents";
import type { ResearchEvent } from "@/lib/research/types";

const reply = (obj: unknown) => ({ text: typeof obj === "string" ? obj : JSON.stringify(obj) });
const schema = z.object({ answer: z.string(), score: z.number() });
const fixtMatch = { id: "0000000001", cik: "0000000001", name: "Fixture Corp", ticker: "FIXT" };

beforeEach(() => {
  h.generateContent.mockReset();
  h.search.mockReset();
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_MODEL = "test-model";
});

describe("Gemini service", () => {
  it("fails clearly when the API key is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(generateJson(schema, "x")).rejects.toMatchObject({ code: "missing_key" });
    expect(h.generateContent).not.toHaveBeenCalled();
  });
  it("fails clearly when no model is configured, and accepts an override", async () => {
    delete process.env.GEMINI_MODEL;
    await expect(generateJson(schema, "x")).rejects.toMatchObject({ code: "missing_model" });
    h.generateContent.mockResolvedValue(reply({ answer: "ok", score: 1 }));
    await generateJson(schema, "x", { model: "override-model" });
    expect(h.generateContent.mock.calls[0][0].model).toBe("override-model");
  });
  it("returns validated JSON and requests a JSON schema response", async () => {
    h.generateContent.mockResolvedValue(reply({ answer: "ok", score: 3 }));
    await expect(generateJson(schema, "x")).resolves.toEqual({ answer: "ok", score: 3 });
    const cfg = h.generateContent.mock.calls[0][0].config;
    expect(cfg.responseMimeType).toBe("application/json");
    expect(cfg.responseJsonSchema).toMatchObject({ type: "object" });
  });
  it("accepts JSON wrapped in a code fence", async () => {
    h.generateContent.mockResolvedValue(reply('```json\n{"answer":"ok","score":2}\n```'));
    await expect(generateJson(schema, "x")).resolves.toEqual({ answer: "ok", score: 2 });
  });
  it("retries once on a malformed response, then succeeds", async () => {
    h.generateContent.mockResolvedValueOnce(reply("not json at all")).mockResolvedValueOnce(reply({ answer: "ok", score: 1 }));
    await expect(generateJson(schema, "x")).resolves.toEqual({ answer: "ok", score: 1 });
    expect(h.generateContent.mock.calls[1][0].contents).toContain("could not be used");
  });
  it("never invents a result when the response stays malformed", async () => {
    h.generateContent.mockResolvedValue(reply({ answer: 42 }));
    await expect(generateJson(schema, "x")).rejects.toMatchObject({ code: "malformed" });
    expect(h.generateContent).toHaveBeenCalledTimes(2);
  });
  it("classifies quota, auth and model errors without retrying", async () => {
    h.generateContent.mockRejectedValue(new ApiError({ status: 429, message: "RESOURCE_EXHAUSTED: You exceeded your current quota, please check your plan and billing details. limit: 0" }));
    await expect(generateJson(schema, "x")).rejects.toMatchObject({ code: "quota" });
    expect(h.generateContent).toHaveBeenCalledTimes(1);
    h.generateContent.mockReset().mockRejectedValue(new ApiError({ status: 400, message: "API key not valid. Please pass a valid API key." }));
    await expect(generateJson(schema, "x")).rejects.toMatchObject({ code: "invalid_key" });
    h.generateContent.mockReset().mockRejectedValue(new ApiError({ status: 404, message: "models/nope is not found for API version v1beta" }));
    await expect(generateJson(schema, "x")).rejects.toMatchObject({ code: "model_not_found" });
    expect(h.generateContent).toHaveBeenCalledTimes(1);
  });
  it("retries a rate limit using the server's retry hint", async () => {
    h.generateContent.mockRejectedValueOnce(new ApiError({ status: 429, message: 'RESOURCE_EXHAUSTED per minute. "retryDelay": "0s"' })).mockResolvedValueOnce(reply({ answer: "ok", score: 1 }));
    await expect(generateJson(schema, "x")).resolves.toEqual({ answer: "ok", score: 1 });
    expect(h.generateContent).toHaveBeenCalledTimes(2);
  });
  it("reports a blocked prompt instead of an answer", async () => {
    h.generateContent.mockResolvedValue({ text: "", promptFeedback: { blockReason: "SAFETY" } });
    await expect(generateJson(schema, "x")).rejects.toBeInstanceOf(GeminiError);
  });
});

/* ---------- research workflow ---------- */

const ins = (text: string, basis = "ai_interpretation", reference = "") => ({ text, basis, reference });
function fakeGemini(overrides: Record<string, unknown> = {}) {
  h.generateContent.mockImplementation(async ({ contents }: { contents: string }) => {
    const p = String(contents);
    if (p.startsWith("Extract the research requirement"))
      return reply(overrides.requirement ?? { isCompanyResearchRequest: true, companyName: "Fixture Corp", ticker: "FIXT", tickerStatedByUser: true, exchangeOrCountry: "", objective: "Understand Fixture Corp", timeHorizon: "long", focusAreas: [] });
    if (p.startsWith("Analyse the business"))
      return reply({ overview: "Makes fixtures.", businessModel: [ins("Sells fixtures.")], productsAndServices: [], revenueStreams: [], customerSegments: [], competitivePositioning: [], industryDynamics: [], growthDrivers: [], strengths: [], weaknesses: [], competitors: [{ name: "Totally Different Co", ticker: "FIXT2", rationale: "peer" }, { name: "Private Rival", ticker: "", rationale: "peer" }] });
    if (p.startsWith("Analyse the financial"))
      return reply(overrides.financial ?? { performanceSummary: "Revenue grew to 1,200 in FY2024.", revenueAndProfitability: [ins("Net margin was 20.0% in FY2024.", "reported_data", "Net income and revenue FY2024")], balanceSheet: [], cashFlow: [], valuation: { summary: "No price.", points: [], assumptions: [], unavailable: ["Price to earnings"] }, dataGaps: [] });
    if (p.startsWith("Identify the main risks")) return reply({ risks: [{ category: "business", title: "Demand", description: "Demand may fall.", likelihood: "medium", impact: "high", basis: "ai_interpretation", reference: "" }] });
    if (p.startsWith("Write the synthesis")) return reply({ executiveSummary: "Fixture Corp is growing.", keyTakeaways: ["Growing"], bullCase: [{ title: "Growth", argument: "Revenue is rising." }], bearCase: [{ title: "Cyclicality", argument: "Demand may fall." }], growthOpportunities: [], competitiveComparison: "", limitations: ["Single filing"] });
    if (p.startsWith("You are the reviewing editor")) return reply({ overallAssessment: "Sound.", issues: [] });
    throw new Error(`unexpected prompt: ${p.slice(0, 40)}`);
  });
}

async function run(input: Record<string, unknown>) {
  const events: ResearchEvent[] = [];
  await runResearch(researchRequestSchema.parse(input), (e) => events.push(e));
  const last = events.filter((e) => e.type !== "stage").at(-1);
  const stages = Object.fromEntries(events.filter((e) => e.type === "stage").map((e) => [e.stage.id, e.stage.status]));
  return { events, last, stages };
}

describe("research agent", () => {
  it("produces a complete, attributed report end to end", async () => {
    fakeGemini();
    h.search.mockImplementation(async (q: string) => (q === "FIXT" ? { matches: [fixtMatch], exactTicker: true } : q === "FIXT2" ? { matches: [{ ...fixtMatch, cik: "0000000002", name: "Unrelated Holdings", ticker: "FIXT2" }], exactTicker: true } : { matches: [], exactTicker: false }));
    const { last, stages } = await run({ query: "Analyze Fixture Corp (FIXT)" });
    expect(last?.type).toBe("result");
    if (last?.type !== "result") return;
    const r = last.report;
    expect(r.ai.status).toBe("complete");
    expect(r.ai.model).toBe("test-model");
    expect(r.company.name).toBe("Fixture Corp");
    expect(r.financials.periods.at(-1)!.metrics.revenue).toMatchObject({ value: 1200, status: "reported" });
    expect(r.sources.some((s) => s.kind === "sec-xbrl" && s.url?.includes("data.sec.gov"))).toBe(true);
    expect(r.disclaimer).toMatch(/not be treated as personalized financial advice/);
    expect(stages).toMatchObject({ requirements: "done", identification: "done", data: "done", business: "done", financial: "done", risk: "done", review: "done", report: "done", valuation: "skipped" });
    // No price was supplied, so nothing is valued.
    expect(r.valuation.metrics.pe.value).toBeNull();
    // An AI-suggested ticker whose registry name does not match the suggested company is rejected.
    expect(r.peers).toHaveLength(1);
    expect(r.unresolvedCompetitors.map((u) => u.name)).toEqual(["Totally Different Co", "Private Rival"]);
    expect(r.checks.find((c) => c.id === "calc")?.status).toBe("pass");
    expect(r.checks.find((c) => c.id === "figures")?.status).toBe("pass");
  });

  it("flags AI figures that are not in the source data", async () => {
    fakeGemini({ financial: { performanceSummary: "Revenue reached $9.9 billion and margins hit 77.7%.", revenueAndProfitability: [], balanceSheet: [], cashFlow: [], valuation: { summary: "", points: [], assumptions: [], unavailable: [] }, dataGaps: [] } });
    h.search.mockResolvedValue({ matches: [fixtMatch], exactTicker: true });
    const { last } = await run({ ticker: "FIXT" });
    if (last?.type !== "result") throw new Error("no result");
    const check = last.report.checks.find((c) => c.id === "figures")!;
    expect(check.status).toBe("warn");
    expect(check.detail).toContain("$9.9 billion");
    expect(check.detail).toContain("77.7%");
  });

  it("returns a data-only report when the API key is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    h.search.mockResolvedValue({ matches: [fixtMatch], exactTicker: true });
    const { last, stages } = await run({ ticker: "FIXT" });
    if (last?.type !== "result") throw new Error("no result");
    expect(h.generateContent).not.toHaveBeenCalled();
    expect(last.report.ai).toMatchObject({ status: "unavailable", business: undefined, synthesis: undefined });
    expect(last.report.ai.errors[0]).toMatchObject({ code: "missing_key" });
    expect(last.report.financials.periods.map((p) => p.label)).toEqual(["FY2022", "FY2023", "FY2024"]);
    expect(stages).toMatchObject({ business: "skipped", financial: "skipped", risk: "skipped", review: "skipped", data: "done" });
  });

  it("stops AI stages on a quota error and fabricates nothing", async () => {
    h.generateContent.mockRejectedValue(new ApiError({ status: 429, message: "RESOURCE_EXHAUSTED quota exceeded, check your plan and billing. limit: 0" }));
    h.search.mockResolvedValue({ matches: [fixtMatch], exactTicker: true });
    const { last } = await run({ ticker: "FIXT" });
    if (last?.type !== "result") throw new Error("no result");
    expect(last.report.ai.status).toBe("unavailable");
    expect(last.report.ai.errors.some((e) => e.code === "quota")).toBe(true);
    expect(last.report.ai.synthesis).toBeUndefined();
    expect(last.report.financials.periods.length).toBeGreaterThan(0);
  });

  it("asks the user to choose when the company is ambiguous", async () => {
    fakeGemini({ requirement: { isCompanyResearchRequest: true, companyName: "Delta", ticker: "", tickerStatedByUser: false, exchangeOrCountry: "", objective: "x", timeHorizon: "", focusAreas: [] } });
    h.search.mockResolvedValue({ exactTicker: false, matches: [{ id: "1", cik: "0000000011", name: "Delta Air Lines, Inc.", ticker: "DAL" }, { id: "2", cik: "0000000012", name: "Delta Apparel, Inc.", ticker: "DLA" }] });
    const { last } = await run({ query: "Research Delta" });
    expect(last).toMatchObject({ type: "clarify" });
    if (last?.type === "clarify") expect(last.candidates).toHaveLength(2);
  });

  it("reports an invalid ticker instead of guessing", async () => {
    fakeGemini();
    h.search.mockResolvedValue({ matches: [], exactTicker: false });
    const { last } = await run({ ticker: "ZZZZQ" });
    expect(last).toMatchObject({ type: "error", code: "not_found" });
    if (last?.type === "error") expect(last.message).toContain("ZZZZQ");
  });

  it("rejects text that is not a research request", async () => {
    fakeGemini({ requirement: { isCompanyResearchRequest: false, companyName: "", ticker: "", tickerStatedByUser: false, exchangeOrCountry: "", objective: "", timeHorizon: "", focusAreas: [] } });
    const { last } = await run({ query: "write me a poem" });
    expect(last).toMatchObject({ type: "error", code: "not_research" });
  });
});

describe("output checks and document grounding", () => {
  it("matches figures in prose against known values across scales", () => {
    const known = [130497e6 / 1e9, 55.6, 4.9];
    const texts = [{ section: "S", text: "Revenue was $130.5 billion with a 55.6% net margin and EPS of $4.90; peers earn 12.3%." }];
    expect(findUnmatchedFigures(texts, known)).toEqual([{ section: "S", figure: "12.3%" }]);
  });
  it("splits assistant answers into facts, views and gaps", () => {
    expect(parseSegments("[FACT] Revenue was 1,200 in FY2024.\n[AI VIEW] Growth looks durable.\n[MISSING] Segment data.")).toEqual([
      { kind: "fact", text: "Revenue was 1,200 in FY2024." },
      { kind: "view", text: "Growth looks durable." },
      { kind: "missing", text: "Segment data." },
    ]);
    expect(parseSegments("Plain text")).toEqual([{ kind: "view", text: "Plain text" }]);
  });
  it("sends small documents whole and ranks pages of large ones", () => {
    const filler = "general corporate narrative about operations and people ".repeat(80);
    const pages = Array.from({ length: 40 }, (_, i) => ({ document: "ar.pdf", page: i + 1, text: i === 27 ? `${filler} Total debt and borrowings rose; notes maturities and credit facility leverage.` : filler }));
    expect(selectPages(pages.slice(0, 2), "debt", 1e6)).toMatchObject({ truncated: false });
    const picked = selectPages(pages, "Explain the debt position.", 20_000);
    expect(picked.truncated).toBe(true);
    expect(picked.pages.map((p) => p.page)).toContain(28);
    expect(picked.pages.length).toBeLessThan(10);
  });
  it("verifies quotes against the cited page", () => {
    const page = "Net revenue increased 12% to $4,210 million, driven primarily by higher unit volumes in the industrial segment.";
    expect(quoteAppears("driven primarily by higher unit volumes", page)).toBe(true);
    expect(quoteAppears("Net revenue increased 12% to $4,210 million", page)).toBe(true);
    expect(quoteAppears("revenue declined due to weaker pricing", page)).toBe(false);
  });
});
