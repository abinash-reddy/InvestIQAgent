import { fail, failFrom } from "@/lib/api";
import { searchCompanies } from "@/lib/data/providers/sec-edgar";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 1) return Response.json({ matches: [] });
  if (q.length > 80) return fail("bad_request", "Search text is too long.");
  try {
    const res = await searchCompanies(q, 8);
    return Response.json({ matches: res.matches, exactTicker: res.exactTicker, source: "SEC EDGAR company registry" });
  } catch (e) {
    return failFrom(e);
  }
}
