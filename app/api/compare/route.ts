import { z } from "zod";
import { failFrom, readBody } from "@/lib/api";
import { DataSourceError, getFinancials } from "@/lib/data/providers/sec-edgar";
import type { CompanyFinancials } from "@/lib/data/types";
import { comparisonWarnings } from "@/lib/research/peers";

const schema = z.object({
  companies: z.array(z.object({ cik: z.string().regex(/^\d{1,10}$/), ticker: z.string().max(12).optional() })).min(2).max(5),
  years: z.number().int().min(2).max(10).optional().default(5),
});

export async function POST(request: Request) {
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  try {
    const results = await Promise.all(
      body.data.companies.map(async (c): Promise<{ ok: true; fin: CompanyFinancials } | { ok: false; cik: string; message: string }> => {
        try {
          return { ok: true, fin: await getFinancials(c.cik, body.data.years, c.ticker) };
        } catch (e) {
          return { ok: false, cik: c.cik, message: e instanceof DataSourceError ? e.message : "Data could not be retrieved." };
        }
      }),
    );
    const companies = results.filter((r) => r.ok).map((r) => r.fin);
    const failures = results.filter((r) => !r.ok);
    const warnings = comparisonWarnings(companies.map((f) => ({ name: f.identity.name, periodEnd: f.periods.at(-1)?.periodEnd, currency: f.currency })));
    for (const f of companies) if (!f.periods.length) warnings.push(`${f.identity.name}: no structured annual financial data on SEC EDGAR.`);
    return Response.json({ companies, failures, warnings });
  } catch (e) {
    return failFrom(e);
  }
}
