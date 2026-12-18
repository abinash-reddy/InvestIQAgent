import { readBody } from "@/lib/api";
import { runResearch } from "@/lib/ai/research-agent";
import { researchRequestSchema } from "@/lib/ai/schemas";
import type { ResearchEvent } from "@/lib/research/types";

export const maxDuration = 300;

/**
 * Runs the research workflow and streams progress as newline-delimited JSON:
 * one ResearchEvent per line (stage updates, then a result, a clarification
 * request, or an error).
 */
export async function POST(request: Request) {
  const body = await readBody(request, researchRequestSchema);
  if ("response" in body) return body.response;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (event: ResearchEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };
      // Keep the streaming response alive across proxies during long AI stages.
      const heartbeat = setInterval(() => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode("\n"));
        } catch {
          open = false;
        }
      }, 10_000);
      try {
        await runResearch(body.data, emit, request.signal);
      } catch (err) {
        console.error("[research] workflow failed", err);
        emit({ type: "error", code: "internal", message: "The research workflow failed unexpectedly. No report was produced. Try again." });
      } finally {
        clearInterval(heartbeat);
        open = false;
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
