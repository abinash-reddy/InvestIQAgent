import { fail } from "@/lib/api";
import { getQuote } from "@/lib/data/providers/quote";

export async function GET(request: Request) {
  const ticker = new URL(request.url).searchParams.get("ticker")?.trim().toUpperCase() ?? "";
  if (!/^[A-Z0-9.\-]{1,12}$/.test(ticker)) return fail("bad_request", "A valid ticker is required.");
  return Response.json(await getQuote(ticker));
}
