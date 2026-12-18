import { fail, failFrom } from "@/lib/api";
import { getFinancials } from "@/lib/data/providers/sec-edgar";

/** Reported financials for one SEC registrant. Used by the watchlist and comparison pages. */
export async function GET(request: Request, ctx: RouteContext<"/api/company/[cik]">) {
  const { cik } = await ctx.params;
  if (!/^\d{1,10}$/.test(cik)) return fail("bad_request", "CIK must be numeric.");
  const url = new URL(request.url);
  const years = Math.min(10, Math.max(1, Number(url.searchParams.get("years")) || 5));
  try {
    return Response.json(await getFinancials(cik, years, url.searchParams.get("ticker") ?? undefined));
  } catch (e) {
    return failFrom(e);
  }
}
