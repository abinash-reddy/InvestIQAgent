import { z } from "zod";
import { fail, failFrom, readBody } from "@/lib/api";
import { generateJson } from "@/lib/ai/gemini";
import { ANALYST_SYSTEM, documentPrompt } from "@/lib/ai/prompts";
import { documentAnswerSchema } from "@/lib/ai/schemas";
import { quoteAppears, selectPages } from "@/lib/documents";

export const maxDuration = 120;

const schema = z.object({
  question: z.string().min(3).max(1500),
  pages: z.array(z.object({ document: z.string().max(200), page: z.number().int().min(1), text: z.string().max(60_000) })).min(1).max(1500),
  model: z.string().max(90).optional(),
});

/**
 * Answers a question from uploaded document text. Text is extracted in the
 * browser; only page text is sent here. Each citation is checked against the
 * cited page before it is returned.
 */
export async function POST(request: Request) {
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  const { question, pages, model } = body.data;
  const selected = selectPages(pages, question);
  if (!selected.pages.length) return fail("no_text", "The uploaded documents contain no extractable text. Scanned PDFs need OCR before they can be analysed.", 422);
  const block = selected.pages.map((p) => `=== ${p.document} | page ${p.page} ===\n${p.text}`).join("\n\n");
  try {
    const answer = await generateJson(documentAnswerSchema, documentPrompt(question, block), { model, system: ANALYST_SYSTEM, signal: request.signal, timeoutMs: 110_000 });
    const citations = answer.citations.map((c) => {
      const page = pages.find((p) => p.page === c.page && (p.document === c.document || pages.every((x) => x.document === pages[0].document)));
      return { ...c, document: page?.document ?? c.document, verified: page ? quoteAppears(c.quote, page.text) : false };
    });
    return Response.json({ ...answer, citations, pagesRead: selected.pages.length, pagesTotal: pages.length, truncated: selected.truncated });
  } catch (e) {
    return failFrom(e);
  }
}
