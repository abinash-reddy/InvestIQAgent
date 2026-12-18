import "server-only";
import { ApiError, GoogleGenAI, type Content, type GenerateContentConfig, type GenerateContentResponse, type Tool } from "@google/genai";
import { z } from "zod";

/**
 * Centralised Gemini access. Everything that talks to the Gemini API goes
 * through this file, and this file only runs on the server: the API key is
 * read from process.env and never sent to the browser.
 */

export type GeminiErrorCode =
  | "missing_key"
  | "missing_model"
  | "invalid_key"
  | "model_not_found"
  | "rate_limit"
  | "quota"
  | "timeout"
  | "blocked"
  | "malformed"
  | "overloaded"
  | "network"
  | "unknown";

export class GeminiError extends Error {
  constructor(
    public code: GeminiErrorCode,
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9._\-/]{2,80}$/;

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function defaultModel(): string | null {
  const m = process.env.GEMINI_MODEL?.trim();
  return m ? m.replace(/^models\//, "") : null;
}

/** Resolves the model for a request: an explicit override, else GEMINI_MODEL. Nothing is hardcoded. */
export function resolveModel(override?: string | null): string {
  const candidate = (override?.trim() || defaultModel() || "").replace(/^models\//, "");
  if (!candidate) {
    throw new GeminiError("missing_model", "No Gemini model is configured. Set GEMINI_MODEL in the server environment, or choose a model in Settings.");
  }
  if (!MODEL_ID.test(candidate)) throw new GeminiError("missing_model", `"${candidate}" is not a valid model id.`);
  return candidate;
}

let client: GoogleGenAI | null = null;
let clientKey = "";
function getClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new GeminiError("missing_key", "The Gemini API key is not configured. Add GEMINI_API_KEY to .env.local on the server and restart.");
  }
  if (!client || clientKey !== key) {
    // SDK retries are disabled: retry and backoff are handled below so that
    // quota errors are surfaced instead of silently retried.
    client = new GoogleGenAI({ apiKey: key, httpOptions: { retryOptions: { attempts: 1 } } });
    clientKey = key;
  }
  return client;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function retryDelaySeconds(message: string): number | null {
  const m = message.match(/retry(?:Delay)?["\s:]+(?:in\s+)?"?(\d+(?:\.\d+)?)s/i) ?? message.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
  return m ? Number(m[1]) : null;
}

export function classifyError(err: unknown): GeminiError {
  if (err instanceof GeminiError) return err;
  const message = err instanceof Error ? err.message : String(err);
  const status = err instanceof ApiError ? err.status : (err as { status?: number })?.status;
  const name = err instanceof Error ? err.name : "";
  if (name === "AbortError" || name === "TimeoutError" || /timed? ?out|deadline/i.test(message)) {
    return new GeminiError("timeout", "Gemini did not respond in time. Try again, or reduce the research depth.", status);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(message)) {
    const daily = /per ?day|PerDay|daily|billing|check your plan/i.test(message) && retryDelaySeconds(message) === null;
    return daily || /limit:\s*0\b/.test(message)
      ? new GeminiError("quota", "The Gemini API quota for this key is exhausted. Check the plan and billing for the key, or choose a different model in Settings.", 429)
      : new GeminiError("rate_limit", "Gemini is rate limiting this API key. Wait a minute and try again.", 429);
  }
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(message)) {
    return new GeminiError("invalid_key", "Gemini rejected the API key. Check GEMINI_API_KEY and that the key has access to the selected model.", status);
  }
  if (status === 404 || /is not found|NOT_FOUND|not supported for generateContent/i.test(message)) {
    return new GeminiError("model_not_found", "The configured Gemini model is not available to this API key. Choose an available model in Settings or fix GEMINI_MODEL.", status);
  }
  if (status === 500 || status === 502 || status === 503 || status === 504 || /UNAVAILABLE|overloaded/i.test(message)) {
    return new GeminiError("overloaded", "Gemini is temporarily unavailable or overloaded. Try again shortly.", status);
  }
  if (/fetch failed|ENOTFOUND|ECONNRESET|ECONNREFUSED|network/i.test(message)) {
    return new GeminiError("network", "The Gemini API could not be reached from the server. Check the network connection.", status);
  }
  return new GeminiError("unknown", `Gemini request failed${status ? ` (HTTP ${status})` : ""}: ${message.slice(0, 300)}`, status);
}

interface CallOptions {
  model?: string | null;
  system?: string;
  temperature?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  signal?: AbortSignal;
}

async function callWithRetry(contents: string | Content[], config: GenerateContentConfig, opts: CallOptions): Promise<GenerateContentResponse> {
  const ai = getClient();
  const model = resolveModel(opts.model);
  const maxAttempts = opts.maxAttempts ?? 2;
  let last: GeminiError | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (opts.signal?.aborted) throw new GeminiError("timeout", "The request was cancelled.");
    const timeoutMs = opts.timeoutMs ?? 45_000;
    const timeout = AbortSignal.timeout(timeoutMs);
    const abortSignal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    try {
      const res = await ai.models.generateContent({
        model,
        contents,
        config: { ...config, systemInstruction: opts.system, temperature: opts.temperature ?? 0.2, abortSignal, httpOptions: { timeout: timeoutMs } },
      });
      const block = res.promptFeedback?.blockReason;
      if (block) throw new GeminiError("blocked", `Gemini declined to answer this request (${block}).`);
      return res;
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const ge = classifyError(err);
      last = ge;
      const retryable = ge.code === "rate_limit" || ge.code === "overloaded" || ge.code === "network" || (ge.code === "timeout" && attempt === 1);
      if (!retryable || attempt === maxAttempts) throw ge;
      const hinted = retryDelaySeconds(raw);
      // Honour the server's retry hint, but never wait longer than 45 seconds.
      if (hinted !== null && hinted > 45) throw ge;
      await sleep(hinted !== null ? (hinted + 1) * 1000 : 2000 * 3 ** (attempt - 1));
    }
  }
  throw last ?? new GeminiError("unknown", "Gemini request failed.");
}

function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const a = trimmed.indexOf("{");
    const b = trimmed.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(trimmed.slice(a, b + 1));
    throw new Error("not JSON");
  }
}

/**
 * Structured generation. The response is constrained with a JSON schema and
 * then validated with Zod. A malformed response gets one corrective retry;
 * after that the call fails with a "malformed" error. It never returns
 * invented or partially valid data.
 */
export async function generateJson<T>(schema: z.ZodType<T>, prompt: string, opts: CallOptions = {}): Promise<T> {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" });
  let problem = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await callWithRetry(
      attempt === 0 ? prompt : `${prompt}\n\nYour previous reply could not be used: ${problem}. Reply again with one JSON object that matches the required schema exactly, with no commentary.`,
      { responseMimeType: "application/json", responseJsonSchema: jsonSchema },
      opts,
    );
    const text = res.text ?? "";
    if (!text.trim()) {
      const reason = res.candidates?.[0]?.finishReason;
      problem = `the reply was empty${reason ? ` (finish reason ${reason})` : ""}`;
      continue;
    }
    let parsed: unknown;
    try {
      parsed = parseJsonLoose(text);
    } catch {
      problem = "it was not valid JSON";
      continue;
    }
    const check = schema.safeParse(parsed);
    if (check.success) return check.data;
    problem = `it did not match the schema (${check.error.issues
      .slice(0, 4)
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ")})`;
  }
  throw new GeminiError("malformed", `Gemini returned a response that could not be validated: ${problem}. No result was produced.`);
}

export interface TextResult {
  text: string;
  response: GenerateContentResponse;
}

export async function generateText(contents: string | Content[], opts: CallOptions & { tools?: Tool[] } = {}): Promise<TextResult> {
  const res = await callWithRetry(contents, opts.tools ? { tools: opts.tools } : {}, opts);
  return { text: res.text ?? "", response: res };
}

/** Lists models the configured key can use for generateContent. Used by the Settings page. */
export async function listModels(): Promise<{ id: string; displayName?: string }[]> {
  const ai = getClient();
  try {
    const out: { id: string; displayName?: string }[] = [];
    const pager = await ai.models.list({ config: { pageSize: 100, abortSignal: AbortSignal.timeout(15_000) } });
    for await (const m of pager) {
      const actions = m.supportedActions ?? [];
      const id = (m.name ?? "").replace(/^models\//, "");
      if (!id || !actions.includes("generateContent")) continue;
      if (/embedding|imagen|veo|tts|audio|image|aqa|live|robotics|computer-use/i.test(id)) continue;
      out.push({ id, displayName: m.displayName });
    }
    return out;
  } catch (err) {
    throw classifyError(err);
  }
}
