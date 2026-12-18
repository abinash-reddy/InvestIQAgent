import "server-only";
import type { Content, FunctionDeclaration, Part } from "@google/genai";
import { getFinancials, getProfile, searchCompanies } from "@/lib/data/providers/sec-edgar";
import { financialsText } from "@/lib/research/context";
import type { ChatSegment } from "@/lib/research/types";
import { generateText } from "./gemini";
import { CHAT_SYSTEM } from "./prompts";

/** Tools the chat assistant may call. Both read from SEC EDGAR; neither can change anything. */
const declarations: FunctionDeclaration[] = [
  {
    name: "lookup_company_financials",
    description: "Fetch reported annual financial statements and calculated ratios for a US-listed company from SEC EDGAR, by ticker. Use for competitor comparisons or to check a figure.",
    parametersJsonSchema: {
      type: "object",
      properties: { ticker: { type: "string", description: "US ticker symbol, e.g. AMD" }, years: { type: "integer", description: "Fiscal years of history, 1 to 5" } },
      required: ["ticker"],
    },
  },
  {
    name: "list_recent_filings",
    description: "List a US-listed company's most recent SEC filings (form type, filing date, link), by ticker.",
    parametersJsonSchema: { type: "object", properties: { ticker: { type: "string" } }, required: ["ticker"] },
  },
];

async function runTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const ticker = String(args.ticker ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9.\-]{1,12}$/.test(ticker)) return { error: "A valid ticker is required." };
  try {
    const res = await searchCompanies(ticker, 1);
    const match = res.exactTicker ? res.matches[0] : null;
    if (!match) return { error: `No company with ticker ${ticker} is in the SEC registry. Data unavailable.` };
    if (name === "lookup_company_financials") {
      const years = Math.min(5, Math.max(1, Number(args.years) || 3));
      const fin = await getFinancials(match.cik, years, match.ticker);
      return { source: "SEC EDGAR XBRL company facts (annual filings, historical)", retrieved: fin.retrievedAt, data: financialsText(fin) };
    }
    if (name === "list_recent_filings") {
      const p = await getProfile(match.cik, match.ticker);
      return { company: p.identity.name, source: "SEC EDGAR filing index", filings: p.filings.slice(0, 10).map((f) => ({ form: f.form, filed: f.filed, periodEnding: f.reportDate, url: f.url })) };
    }
    return { error: `Unknown tool ${name}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The data source failed. Data unavailable." };
  }
}

/** Splits the assistant's labelled paragraphs into typed segments. Unlabelled text is treated as AI view. */
export function parseSegments(text: string): ChatSegment[] {
  const out: ChatSegment[] = [];
  const re = /\[(FACT|AI VIEW|MISSING)\]/gi;
  const marks = [...text.matchAll(re)];
  if (!marks.length) return text.trim() ? [{ kind: "view", text: text.trim() }] : [];
  const lead = text.slice(0, marks[0].index).trim();
  if (lead) out.push({ kind: "view", text: lead });
  marks.forEach((m, i) => {
    const body = text.slice(m.index! + m[0].length, i + 1 < marks.length ? marks[i + 1].index : undefined).trim();
    if (!body) return;
    const label = m[1].toUpperCase();
    out.push({ kind: label === "FACT" ? "fact" : label === "MISSING" ? "missing" : "view", text: body });
  });
  return out;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export async function answerChat(input: { context: string; history: ChatTurn[]; question: string; model?: string; signal?: AbortSignal }) {
  const contents: Content[] = [
    ...input.history.slice(-10).map((t): Content => ({ role: t.role === "user" ? "user" : "model", parts: [{ text: t.text }] })),
    { role: "user", parts: [{ text: input.question }] },
  ];
  const system = `${CHAT_SYSTEM}\n\nRESEARCH CONTEXT\n${input.context}`;
  const toolsUsed: string[] = [];
  for (let round = 0; round < 4; round++) {
    const allowTools = round < 3;
    const { text, response } = await generateText(contents, { model: input.model, system, signal: input.signal, timeoutMs: 90_000, tools: allowTools ? [{ functionDeclarations: declarations }] : undefined });
    const calls = allowTools ? (response.functionCalls ?? []) : [];
    if (!calls.length) return { text, segments: parseSegments(text), toolsUsed };
    const modelTurn = response.candidates?.[0]?.content;
    if (modelTurn) contents.push(modelTurn);
    const parts: Part[] = [];
    for (const call of calls.slice(0, 4)) {
      const name = call.name ?? "";
      const result = await runTool(name, (call.args ?? {}) as Record<string, unknown>);
      toolsUsed.push(`${name === "lookup_company_financials" ? "SEC financials" : "SEC filings"}: ${String(call.args?.ticker ?? "").toUpperCase()}`);
      parts.push({ functionResponse: { id: call.id, name, response: result } });
    }
    contents.push({ role: "user", parts });
  }
  return { text: "", segments: [], toolsUsed };
}
