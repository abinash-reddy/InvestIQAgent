import { z } from "zod";
import { failFrom, readBody } from "@/lib/api";
import { generateJson } from "@/lib/ai/gemini";
import { ANALYST_SYSTEM, comparePrompt } from "@/lib/ai/prompts";
import { compareInsightSchema } from "@/lib/ai/schemas";

export const maxDuration = 120;

const schema = z.object({ data: z.string().min(20).max(60_000), model: z.string().max(90).optional() });

/** AI narrative for a comparison. The client sends the exact table it displays. */
export async function POST(request: Request) {
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  try {
    const insight = await generateJson(compareInsightSchema, comparePrompt(body.data.data), { model: body.data.model, system: ANALYST_SYSTEM, signal: request.signal });
    return Response.json({ insight });
  } catch (e) {
    return failFrom(e);
  }
}
