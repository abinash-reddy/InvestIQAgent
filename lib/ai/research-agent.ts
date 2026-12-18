import "server-only";
import { computeValuation } from "@/lib/data/calculations";
import { buildFinancialsFromManual } from "@/lib/data/providers/manual";
import { getQuote, quoteProviderConfigured } from "@/lib/data/providers/quote";
import { DataSourceError, type FilingExcerpts, findByCik, getFilingExcerpts, getFinancials, nameTokens, searchCompanies } from "@/lib/data/providers/sec-edgar";
import type { CompanyFinancials, CompanyMatch, ManualDataset, PriceInput, SourceRef } from "@/lib/data/types";
import { financialsText, peersText, valuationText } from "@/lib/research/context";
import { comparisonWarnings, toPeerRow } from "@/lib/research/peers";
import { type AiStageError, type PeerRow, type ResearchEvent, type ResearchReport, type StageId, type StageState, STAGES } from "@/lib/research/types";
import { GeminiError, classifyError, generateJson, generateText, geminiConfigured, resolveModel } from "./gemini";
import { ANALYST_SYSTEM, GROUNDING_PROMPT, businessPrompt, financialPrompt, requirementPrompt, reviewPrompt, riskPrompt, synthesisPrompt } from "./prompts";
import { assembleReport, mergeSources } from "./report-generator";
import { type Requirement, type ResearchRequest, businessSchema, financialSchema, requirementSchema, reviewSchema, riskSchema, synthesisSchema } from "./schemas";

/**
 * The research agent: a ten-stage workflow that separates what is looked up
 * (company identity, financial statements, filings: deterministic, sourced)
 * from what is reasoned about (Gemini, always labelled as AI output).
 * If Gemini is unavailable the data stages still run and the report says
 * plainly which AI sections are missing. Nothing is substituted.
 */

type Emit = (event: ResearchEvent) => void;

const YEARS = { quick: 3, standard: 5, deep: 10 } as const;
const EXCERPT_CHARS = { quick: 14_000, standard: 28_000, deep: 48_000 } as const;

class Stages {
  readonly list: StageState[] = STAGES.map((s) => ({ id: s.id, label: s.label, status: "pending" }));
  constructor(private emit: Emit) {}
  set(id: StageId, status: StageState["status"], detail?: string) {
    const s = this.list.find((x) => x.id === id)!;
    s.status = status;
    s.detail = detail;
    this.emit({ type: "stage", stage: { ...s } });
  }
}

interface Resolution {
  match?: CompanyMatch;
  note?: string;
  candidates?: CompanyMatch[];
  error?: string;
}

/** Stage 2. Confirms identity against the SEC registry; asks rather than guesses when ambiguous. */
export async function resolveCompany(name: string, ticker: string, tickerIsUserStated: boolean): Promise<Resolution> {
  const t = ticker.trim().toUpperCase();
  if (t) {
    const res = await searchCompanies(t, 8);
    const exact = res.exactTicker ? res.matches[0] : undefined;
    if (exact) {
      const overlap = !name || nameTokens(name).some((tok) => nameTokens(exact.name).some((n) => n.startsWith(tok) || tok.startsWith(n)));
      if (tickerIsUserStated && overlap) return { match: exact, note: `Matched ticker ${exact.ticker} to ${exact.name} in the SEC company registry.` };
      if (tickerIsUserStated && !overlap) {
        const byName = (await searchCompanies(name, 6)).matches;
        return { candidates: dedupe([exact, ...byName]), note: `Ticker ${t} belongs to ${exact.name}, which does not match the name "${name}".` };
      }
      if (overlap) return { match: exact, note: `Ticker ${exact.ticker} was inferred by the AI from the company name and confirmed against the SEC company registry (${exact.name}).` };
    } else if (!name) {
      return res.matches.length ? { candidates: res.matches, note: `No listed company has the exact ticker ${t}.` } : { error: `No company with ticker "${t}" was found in the SEC registry.` };
    }
  }
  const q = name.trim() || t;
  const res = await searchCompanies(q, 8);
  if (!res.matches.length) return { error: `No company matching "${q}"${t && t !== q ? ` or ticker "${t}"` : ""} was found in the SEC EDGAR registry.` };
  const ciks = new Set(res.matches.map((m) => m.cik));
  if (ciks.size === 1) return { match: res.matches[0], note: `Matched "${q}" to ${res.matches[0].name} in the SEC company registry.` };
  const qt = nameTokens(q).join(" ");
  const exactName = res.matches.filter((m) => nameTokens(m.name).join(" ") === qt);
  if (new Set(exactName.map((m) => m.cik)).size === 1 && res.matches.filter((m) => m.cik !== exactName[0].cik).every((m) => nameTokens(m.name).length > nameTokens(q).length + 1)) {
    return { match: exactName[0], note: `Matched "${q}" to ${exactName[0].name} in the SEC company registry.` };
  }
  return { candidates: res.matches, note: `Several registered companies match "${q}".` };
}

const dedupe = (list: CompanyMatch[]) => list.filter((m, i) => list.findIndex((x) => x.cik === m.cik && x.ticker === m.ticker) === i);

export async function runResearch(req: ResearchRequest, emit: Emit, signal?: AbortSignal): Promise<void> {
  const stages = new Stages(emit);
  const errors: AiStageError[] = [];
  const aiOpts = { model: req.model, system: ANALYST_SYSTEM, signal };

  // Is the AI layer usable at all? Decided once, reported honestly.
  let aiReady = geminiConfigured();
  let aiBlocked: GeminiError | null = null;
  let model: string | undefined;
  if (!aiReady) aiBlocked = new GeminiError("missing_key", "The Gemini API key is not configured on the server, so AI analysis was skipped. Add GEMINI_API_KEY to .env.local and run the research again.");
  else {
    try {
      model = resolveModel(req.model);
    } catch (e) {
      aiBlocked = classifyError(e);
      aiReady = false;
    }
  }
  if (aiBlocked) errors.push({ stage: "requirements", code: aiBlocked.code, message: aiBlocked.message });

  /** Runs one AI stage. On a fatal error (bad key, quota) later AI stages are skipped. */
  const ai = async <T>(stage: StageId, label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    if (!aiReady) {
      stages.set(stage, "skipped", aiBlocked ? "AI analysis unavailable" : undefined);
      return undefined;
    }
    stages.set(stage, "running", label);
    try {
      const out = await fn();
      stages.set(stage, "done");
      return out;
    } catch (e) {
      const ge = classifyError(e);
      errors.push({ stage, code: ge.code, message: ge.message });
      stages.set(stage, "error", ge.message);
      if (["missing_key", "invalid_key", "quota", "model_not_found", "missing_model"].includes(ge.code)) {
        aiReady = false;
        aiBlocked = ge;
      }
      return undefined;
    }
  };

  /* ---- Stage 1: requirement analysis ---- */
  let requirement: Requirement | undefined;
  const manual = req.manual as ManualDataset | undefined;
  if (manual) {
    stages.set("requirements", "skipped", "Using your manual dataset");
  } else {
    requirement = await ai("requirements", "Reading the request", () => generateJson(requirementSchema, requirementPrompt(req), { ...aiOpts, temperature: 0, timeoutMs: 45_000 }));
  }
  const name = (req.companyName || requirement?.companyName || "").trim();
  const ticker = (req.ticker || requirement?.ticker || "").trim();
  const objective = requirement?.objective || req.query || `Fundamental research on ${name || ticker}`;
  if (requirement && !requirement.isCompanyResearchRequest && !req.companyName && !req.ticker && !req.cik) {
    emit({ type: "error", code: "not_research", message: "That does not look like a request to research a company. Enter a company name or ticker, for example \"Analyze NVIDIA for a long-term fundamental research perspective\"." });
    return;
  }

  /* ---- Stage 2: company identification ---- */
  let fin: CompanyFinancials;
  let identificationNote: string;
  let excerpts: FilingExcerpts | null = null;
  const years = YEARS[req.depth];
  try {
    if (manual) {
      stages.set("identification", "skipped", "Company defined by your manual dataset");
      stages.set("data", "running", "Reading manual dataset");
      fin = buildFinancialsFromManual(manual);
      identificationNote = "Company identity and figures were entered manually. They were not checked against a registry.";
      stages.set("data", "done", `${fin.periods.length} fiscal years entered manually`);
    } else {
      stages.set("identification", "running", "Checking the SEC company registry");
      let match: CompanyMatch | null = null;
      if (req.cik) {
        match = await findByCik(req.cik);
        identificationNote = match ? `You selected ${match.name} (CIK ${match.cik}).` : "";
        if (!match) match = { id: req.cik.padStart(10, "0"), cik: req.cik.padStart(10, "0"), name: name || `CIK ${req.cik}`, ticker };
      } else {
        if (!name && !ticker) {
          stages.set("identification", "error", "No company given");
          emit({ type: "error", code: "no_company", message: requirement ? "No company could be identified in the request. Enter a company name or a ticker." : "AI is unavailable to interpret free text, so enter the company name or ticker in the fields provided." });
          return;
        }
        const r = await resolveCompany(name, ticker, Boolean(req.ticker) || Boolean(requirement?.tickerStatedByUser));
        if (r.error) {
          stages.set("identification", "error", r.error);
          emit({
            type: "error",
            code: "not_found",
            message: `${r.error} Check the spelling or ticker. Companies that do not file with the US SEC are not in this source: use Financial Analysis to enter figures manually or upload a report.`,
          });
          return;
        }
        if (!r.match) {
          stages.set("identification", "done", "Waiting for you to confirm the company");
          emit({ type: "clarify", message: `${r.note} Select the company you mean.`, candidates: r.candidates ?? [] });
          return;
        }
        match = r.match;
        identificationNote = r.note ?? "";
      }
      stages.set("identification", "done", `${match.name}${match.ticker ? ` (${match.ticker})` : ""}`);

      /* ---- Stage 3: data collection ---- */
      stages.set("data", "running", "Fetching SEC EDGAR filings and XBRL facts");
      fin = await getFinancials(match.cik, years, match.ticker || ticker);
      if (aiReady) {
        try {
          excerpts = await getFilingExcerpts(fin.filings, EXCERPT_CHARS[req.depth]);
        } catch {
          excerpts = null;
        }
        if (!excerpts) fin.warnings.push("The latest annual filing's text could not be read, so the business and risk analysis rely on AI general knowledge rather than the filing.");
      }
      stages.set("data", "done", fin.periods.length ? `${fin.periods.length} fiscal years, ${fin.filings.length} recent filings${excerpts ? ", annual report text" : ""}` : "No structured financial data found");
    }
  } catch (e) {
    const message = e instanceof DataSourceError ? e.message : "The financial data source failed unexpectedly.";
    const running = stages.list.find((s) => s.status === "running");
    if (running) stages.set(running.id, "error", message);
    emit({ type: "error", code: "data_source", message });
    return;
  }

  /* ---- Stage 6 inputs: price and deterministic valuation ---- */
  let price: PriceInput | null = req.price ?? null;
  const extraSources: SourceRef[] = [];
  if (!price && fin.identity.ticker && fin.identity.origin === "sec" && quoteProviderConfigured()) {
    const q = await getQuote(fin.identity.ticker);
    price = q.price;
    if (!q.price) fin.warnings.push(q.message);
  }
  if (price) {
    extraSources.push({
      id: "price",
      kind: price.status === "manual" ? "manual" : "quote",
      name: price.status === "manual" ? `Share price entered manually (${price.currency} ${price.price})` : `${price.sourceName}: share price ${price.currency} ${price.price}`,
      url: price.sourceUrl,
      retrievedAt: new Date().toISOString(),
      detail: `As of ${price.asOf}. ${price.status === "manual" ? "Not verified." : "Delayed, not real time."}`,
    });
  }
  const valuation = computeValuation(fin.periods.at(-1), fin.sharesOutstanding, price);
  if (excerpts) extraSources.push(excerpts.source);

  const company = `${fin.identity.name}${fin.identity.ticker ? ` (${fin.identity.ticker})` : ""}`;
  const dataBlock = financialsText(fin);
  const valBlock = valuationText(valuation, fin);
  const filingBlock = (label: string, text?: string) => (text && excerpts ? `\n\nFILING EXCERPT: Form ${excerpts.filing.form} filed ${excerpts.filing.filed}, ${label}\n"""\n${text}\n"""` : "");

  /* ---- Stages 4, 5, 8: business, financial and risk analysis ---- */
  const [business, financial, risks] = await Promise.all([
    ai("business", "Analysing the business model", () =>
      generateJson(businessSchema, businessPrompt({ company, objective, depth: req.depth, hasFiling: Boolean(excerpts?.business), data: dataBlock + filingBlock("Business", excerpts?.business) }), aiOpts),
    ),
    fin.periods.length
      ? ai("financial", "Interpreting financial performance", () =>
          generateJson(financialSchema, financialPrompt({ company, objective, depth: req.depth, data: `${dataBlock}\n\n${valBlock}${filingBlock("Management's discussion and analysis", excerpts?.mdna)}` }), aiOpts),
        )
      : (stages.set("financial", "skipped", "No financial data to analyse"), undefined),
    ai("risk", "Assessing risks", () =>
      generateJson(riskSchema, riskPrompt({ company, depth: req.depth, hasFiling: Boolean(excerpts?.risks), data: dataBlock + filingBlock("Risk factors", excerpts?.risks) }), aiOpts),
    ),
  ]);

  stages.set(
    "valuation",
    price ? "done" : "skipped",
    price ? `Multiples calculated from a ${price.status === "manual" ? "manually entered" : "delayed"} share price` : "No share price source connected. Enter a price on the report to calculate multiples",
  );

  /* ---- Optional: Google Search grounding for recent developments ---- */
  let recentDevelopments: ResearchReport["ai"]["recentDevelopments"];
  if (req.useSearchGrounding && aiReady && fin.identity.origin === "sec") {
    try {
      const g = await generateText(GROUNDING_PROMPT(company), { model: req.model, tools: [{ googleSearch: {} }], timeoutMs: 60_000, maxAttempts: 2, signal });
      const chunks = g.response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const web = chunks.map((c) => c.web).filter((w): w is { uri: string; title?: string } => Boolean(w?.uri));
      // Only keep the summary when Google actually returned sources for it.
      if (g.text.trim() && web.length) {
        const sources = web.filter((w, i) => web.findIndex((x) => x.uri === w.uri) === i).slice(0, 10).map((w) => ({ title: w.title ?? w.uri, url: w.uri }));
        recentDevelopments = { text: g.text.trim(), sources };
        const at = new Date().toISOString();
        sources.forEach((s, i) => extraSources.push({ id: `web-${i}`, kind: "web-grounding", name: `Web source via Google Search: ${s.title}`, url: s.url, retrievedAt: at }));
      } else {
        errors.push({ stage: "grounding", code: "no_sources", message: "Google Search grounding returned no citable sources, so no recent developments section was added." });
      }
    } catch (e) {
      const ge = classifyError(e);
      errors.push({ stage: "grounding", code: ge.code, message: `Recent developments (Google Search grounding) were not added: ${ge.message} The selected model or key may not support search grounding.` });
    }
  }

  /* ---- Stage 7: competitive analysis (peer data from SEC, same pipeline) ---- */
  stages.set("competitive", "running", "Collecting peer financials");
  const peers: PeerRow[] = [toPeerRow(fin, "subject")];
  const unresolved: { name: string; reason: string }[] = [];
  const wanted: { ticker: string; name: string; origin: "user" | "ai"; rationale?: string }[] = [
    ...req.competitors.filter(Boolean).map((t) => ({ ticker: t.toUpperCase(), name: t.toUpperCase(), origin: "user" as const })),
    ...(business?.competitors ?? []).map((c) => ({ ticker: c.ticker.toUpperCase().trim(), name: c.name, origin: "ai" as const, rationale: c.rationale })),
  ];
  const seen = new Set<string>([fin.identity.cik ?? fin.identity.id]);
  for (const w of wanted) {
    if (peers.length >= 5) break;
    if (!w.ticker) {
      unresolved.push({ name: w.name, reason: "No US-listed ticker identified, so no SEC data was retrieved." });
      continue;
    }
    try {
      const res = await searchCompanies(w.ticker, 1);
      const m = res.exactTicker ? res.matches[0] : undefined;
      // An AI-suggested ticker must also match the suggested name before it is trusted.
      const nameOk = w.origin === "user" || (m && nameTokens(w.name).some((tok) => nameTokens(m.name).some((n) => n.startsWith(tok) || tok.startsWith(n))));
      if (!m || !nameOk) {
        unresolved.push({ name: w.name, reason: m ? `Ticker ${w.ticker} belongs to ${m.name}, which does not match; skipped.` : `Ticker ${w.ticker} is not in the SEC registry.` });
        continue;
      }
      if (seen.has(m.cik)) continue;
      seen.add(m.cik);
      const pf = await getFinancials(m.cik, 2, m.ticker);
      peers.push(toPeerRow(pf, w.origin, w.rationale));
      extraSources.push(...pf.sources.filter((s) => s.kind === "sec-xbrl"));
    } catch {
      unresolved.push({ name: w.name, reason: "SEC EDGAR data could not be retrieved." });
    }
  }
  const peerWarnings = comparisonWarnings(peers.filter((p) => !p.error).map((p) => ({ name: p.identity.name, periodEnd: p.periodEnd, currency: p.currency })));
  stages.set("competitive", peers.length > 1 ? "done" : "skipped", peers.length > 1 ? `${peers.length - 1} peer${peers.length === 2 ? "" : "s"} with SEC data` : "No peers with retrievable data. Add competitor tickers to compare");

  /* ---- Stage 10 (draft): synthesis ---- */
  const priorAnalysis = JSON.stringify({ business, financial, risks: risks?.risks });
  let synthesis;
  if (aiReady && (business || financial || risks)) {
    stages.set("report", "running", "Drafting summary, bull and bear cases");
    try {
      synthesis = await generateJson(
        synthesisSchema,
        synthesisPrompt({ company, objective, timeframe: req.timeframe, depth: req.depth, data: `${dataBlock}\n\n${valBlock}\n\n${peersText(peers)}\n\nPRIOR ANALYSIS (AI-generated, JSON)\n${priorAnalysis}` }),
        aiOpts,
      );
    } catch (e) {
      const ge = classifyError(e);
      errors.push({ stage: "report", code: ge.code, message: ge.message });
      if (["quota", "invalid_key", "model_not_found"].includes(ge.code)) aiReady = false;
    }
  }

  /* ---- Stage 9: AI review of the draft ---- */
  const review = synthesis
    ? await ai("review", "Checking the draft against source data", () =>
        generateJson(
          reviewSchema,
          reviewPrompt({ company, data: `SOURCE DATA\n${dataBlock}\n\n${valBlock}\n\n${peersText(peers)}${filingBlock("Business (for fact checking)", excerpts?.business?.slice(0, 12_000))}\n\nDRAFT (JSON)\n${JSON.stringify({ business, financial, risks, synthesis })}` }),
          { ...aiOpts, temperature: 0 },
        ),
      )
    : (stages.set("review", "skipped", aiBlocked ? "AI analysis unavailable" : "No AI draft to review"), undefined);

  /* ---- Stage 10: final report ---- */
  const produced = [business, financial, risks, synthesis].filter(Boolean).length;
  const status: ResearchReport["ai"]["status"] = produced === 0 ? "unavailable" : errors.some((e) => e.stage !== "grounding") || !synthesis ? "partial" : "complete";
  stages.set("report", "done", status === "complete" ? "Report assembled" : status === "partial" ? "Report assembled with some AI sections missing" : "Data-only report assembled (no AI analysis)");

  const report = assembleReport({
    request: { query: req.query, timeframe: req.timeframe, depth: req.depth, objective },
    requirement,
    company: fin.identity,
    identificationNote,
    financials: fin,
    valuation,
    peers,
    peerWarnings,
    unresolvedCompetitors: unresolved,
    filing: excerpts
      ? { form: excerpts.filing.form, filed: excerpts.filing.filed, url: excerpts.filing.url, sections: [excerpts.business && "Business", excerpts.risks && "Risk factors", excerpts.mdna && "Management's discussion and analysis"].filter(Boolean) as string[] }
      : undefined,
    ai: { status, model: produced ? model : undefined, errors, business, financial, risks, synthesis, review, recentDevelopments },
    sources: mergeSources(fin.sources, extraSources),
    stages: stages.list.map((s) => ({ ...s })),
  });
  emit({ type: "result", report });
}
