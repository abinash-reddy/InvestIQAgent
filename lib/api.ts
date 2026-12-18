import "server-only";
import type { z } from "zod";
import { GeminiError, classifyError } from "@/lib/ai/gemini";
import { DataSourceError } from "@/lib/data/providers/sec-edgar";

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export function fail(code: string, message: string, status = 400): Response {
  return Response.json({ error: { code, message } } satisfies ApiErrorBody, { status });
}

const GEMINI_STATUS: Record<string, number> = { missing_key: 503, missing_model: 503, invalid_key: 502, model_not_found: 502, rate_limit: 429, quota: 429, timeout: 504, overloaded: 503, blocked: 422, malformed: 502, network: 502 };

/** Maps any thrown error to an honest JSON error response. */
export function failFrom(err: unknown): Response {
  if (err instanceof DataSourceError) return fail(`data_${err.code}`, err.message, err.code === "not_found" ? 404 : err.code === "rate_limited" ? 429 : 502);
  if (err instanceof GeminiError) return fail(err.code, err.message, GEMINI_STATUS[err.code] ?? 500);
  const ge = classifyError(err);
  if (ge.code !== "unknown") return fail(ge.code, ge.message, GEMINI_STATUS[ge.code] ?? 500);
  console.error("[api] unexpected error", err);
  return fail("internal", "Something went wrong on the server. Try again.", 500);
}

export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<{ data: T } | { response: Response }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { response: fail("bad_request", "The request body is not valid JSON.") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { response: fail("bad_request", `Invalid request: ${first.path.join(".") || "body"} ${first.message}.`) };
  }
  return { data: parsed.data };
}
