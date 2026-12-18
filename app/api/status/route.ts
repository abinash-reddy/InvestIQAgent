import { connection } from "next/server";
import { defaultModel, geminiConfigured, listModels, classifyError } from "@/lib/ai/gemini";
import { quoteProviderConfigured } from "@/lib/data/providers/quote";
import { secUserAgentIsDefault } from "@/lib/data/providers/sec-edgar";

/** Reports which integrations are configured. Never returns secrets. */
export async function GET(request: Request) {
  await connection();
  const wantModels = new URL(request.url).searchParams.get("models") === "1";
  const configured = geminiConfigured();
  let models: { id: string; displayName?: string }[] | undefined;
  let modelsError: string | undefined;
  if (wantModels && configured) {
    try {
      models = await listModels();
    } catch (e) {
      modelsError = classifyError(e).message;
    }
  }
  return Response.json({
    gemini: { configured, defaultModel: defaultModel(), models, modelsError },
    sec: { identified: !secUserAgentIsDefault() },
    quotes: { configured: quoteProviderConfigured(), provider: quoteProviderConfigured() ? "Alpha Vantage (delayed)" : null },
  });
}
