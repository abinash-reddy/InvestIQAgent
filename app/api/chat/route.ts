import { z } from "zod";
import { fail, failFrom, readBody } from "@/lib/api";
import { answerChat } from "@/lib/ai/chat";

export const maxDuration = 120;

const schema = z.object({
  context: z.string().min(10).max(200_000),
  question: z.string().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(8000) })).max(20).optional().default([]),
  model: z.string().max(90).optional(),
});

export async function POST(request: Request) {
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  try {
    const out = await answerChat({ ...body.data, signal: request.signal });
    if (!out.text.trim()) return fail("malformed", "Gemini returned an empty answer. Nothing was generated; try rephrasing the question.", 502);
    return Response.json(out);
  } catch (e) {
    return failFrom(e);
  }
}
