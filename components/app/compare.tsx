"use client";

import { GitCompareArrows, Sparkles, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState, Notice, PageHeader, Shimmer, Spinner } from "@/components/app/bits";
import { CompanySearch } from "@/components/app/company-search";
import { inputClass } from "@/components/app/form";
import { CompanyBarChart, IndexedLineChart, SERIES } from "@/components/report/charts";
import { AiLabel, PeerTable } from "@/components/report/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CompareInsight } from "@/lib/ai/schemas";
import { computeValuation } from "@/lib/data/calculations";
import { type CompanyFinancials, type CompanyMatch, type MetricKey, type RatioKey, METRIC_META, VALUATION_KEYS } from "@/lib/data/types";
import { formatDate, formatPoint } from "@/lib/format";
import { postJson } from "@/lib/research/client";
import { peersText } from "@/lib/research/context";
import { toPeerRow } from "@/lib/research/peers";
import { logActivity } from "@/lib/storage/db";
import { useServerStatus, useSettings } from "@/lib/storage/hooks";

interface Result {
  companies: CompanyFinancials[];
  failures: { cik: string; message: string }[];
  warnings: string[];
}

const CHARTS: { key: MetricKey | RatioKey; from: "metrics" | "ratios"; title: string }[] = [
  { key: "revenue", from: "metrics", title: "Revenue" },
  { key: "netMargin", from: "ratios", title: "Net profit margin" },
  { key: "epsDiluted", from: "metrics", title: "Diluted EPS" },
  { key: "debtToEquity", from: "ratios", title: "Debt to equity" },
  { key: "freeCashFlow", from: "metrics", title: "Free cash flow" },
  { key: "revenueGrowth", from: "ratios", title: "Revenue growth" },
];

export function Compare() {
  const settings = useSettings();
  const { status } = useServerStatus();
  const [picked, setPicked] = useState<CompanyMatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [insight, setInsight] = useState<{ loading: boolean; data?: CompareInsight; error?: string }>({ loading: false });

  const run = async () => {
    setBusy(true);
    setError(null);
    setInsight({ loading: false });
    try {
      const res = await postJson<Result>("/api/compare", { companies: picked.map((p) => ({ cik: p.cik, ticker: p.ticker })), years: 5 });
      setResult(res);
      logActivity("compare", `Compared ${res.companies.map((c) => c.identity.ticker ?? c.identity.name).join(", ")}`, "/compare");
    } catch (e) {
      setError((e as Error).message);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  const companies = useMemo(() => result?.companies.filter((c) => c.periods.length) ?? [], [result]);
  // Colour follows the company's position in the selection, so it never changes when sorting.
  const colorOf = (f: CompanyFinancials) => SERIES[Math.max(0, picked.findIndex((p) => p.cik === f.identity.cik)) % SERIES.length];
  const short = (f: CompanyFinancials) => f.identity.ticker ?? f.identity.name.slice(0, 10);
  const rows = useMemo(() => companies.map((c) => toPeerRow(c, "user")), [companies]);
  const mixedCurrency = new Set(companies.map((c) => c.currency)).size > 1;

  const askInsight = async () => {
    setInsight({ loading: true });
    try {
      const res = await postJson<{ insight: CompareInsight }>("/api/compare/insight", { data: `${peersText(rows.map((r, i) => ({ ...r, origin: i === 0 ? "subject" : "user" }))).replace(/ \[subject\]/g, "")}\n\nWarnings: ${result?.warnings.join(" ") || "none"}`, model: settings.model || undefined });
      setInsight({ loading: false, data: res.insight });
    } catch (e) {
      setInsight({ loading: false, error: (e as Error).message });
      toast.error("AI comparison was not generated");
    }
  };

  return (
    <div>
      <PageHeader title="Compare companies" description="Put two to five companies side by side on reported figures from their latest annual filings." />

      <div className="panel mb-5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {picked.map((p, i) => (
            <span key={p.cik} className="inline-flex items-center gap-2 rounded-full border border-hairline bg-muted/50 py-1 pl-2.5 pr-1 text-sm">
              <span className="size-2.5 rounded-sm" style={{ background: SERIES[i % SERIES.length] }} />
              <span className="nums font-medium text-ink">{p.ticker}</span>
              <span className="max-w-40 truncate text-muted-foreground">{p.name}</span>
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPicked((x) => x.filter((y) => y.cik !== p.cik))} className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {picked.length === 0 && <p className="text-sm text-muted-foreground">No companies selected yet.</p>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {picked.length < 5 ? (
            <CompanySearch className="min-w-60 flex-1" onSelect={(m) => setPicked((x) => (x.some((y) => y.cik === m.cik) ? x : [...x, m]))} exclude={picked.map((p) => p.cik)} placeholder={picked.length ? "Add another company" : "Add the first company"} ariaLabel="Add a company to compare" />
          ) : (
            <p className="flex-1 text-sm text-muted-foreground">Five companies is the maximum.</p>
          )}
          <Button onClick={run} disabled={picked.length < 2 || busy} className="h-9 px-3.5">
            {busy ? <Spinner /> : <GitCompareArrows />} Compare {picked.length >= 2 ? `${picked.length} companies` : ""}
          </Button>
        </div>
        {picked.length === 1 && <p className="mt-2 text-xs text-muted-foreground">Add at least one more company to compare.</p>}
      </div>

      {busy && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => <Shimmer key={i} className="h-64" />)}
        </div>
      )}
      {error && !busy && <Notice tone="error" title="Comparison failed">{error}</Notice>}
      {!result && !busy && !error && (
        <EmptyState icon={GitCompareArrows} title="Select companies to compare">Figures come from each company's latest annual filing on SEC EDGAR. Mismatched fiscal periods and currencies are flagged.</EmptyState>
      )}

      {result && !busy && (
        <div className="space-y-6">
          {result.failures.map((f) => (
            <Notice key={f.cik} tone="error" title={`CIK ${f.cik.replace(/^0+/, "")}: data unavailable`}>{f.message}</Notice>
          ))}
          {result.warnings.map((w, i) => (
            <Notice key={i} tone="warn" title="Compare with care">{w}</Notice>
          ))}

          {companies.length >= 2 ? (
            <>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="Companies and their fiscal periods">
                {companies.map((c) => (
                  <li key={c.identity.id} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-sm" style={{ background: colorOf(c) }} />
                    <span className="font-medium text-ink">{short(c)}</span>
                    <span className="nums text-muted-foreground">{c.periods.at(-1)!.label}, ended {formatDate(c.periods.at(-1)!.periodEnd)}, {c.currency}</span>
                  </li>
                ))}
              </ul>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {CHARTS.map((ch) => {
                  const kind = METRIC_META[ch.key].kind;
                  const isMoney = kind === "money";
                  return (
                    <CompanyBarChart
                      key={ch.key}
                      title={ch.title}
                      subtitle={`Latest fiscal year for each company${isMoney && mixedCurrency ? ". Currencies differ: not directly comparable" : isMoney ? `, ${companies[0].currency}` : ""}`}
                      kind={kind === "shares" ? "money" : kind}
                      currency={companies[0].currency}
                      data={companies.map((c) => {
                        const p = c.periods.at(-1)!;
                        const dp = ch.from === "metrics" ? p.metrics[ch.key as MetricKey] : p.ratios[ch.key as RatioKey];
                        return { name: short(c), value: dp.value, color: colorOf(c), period: `${p.label}, ended ${p.periodEnd}` };
                      })}
                    />
                  );
                })}
              </div>

              <IndexedLineChart
                title="Revenue growth path"
                subtitle="Revenue indexed to 100 at each company's first year shown, so companies of different size share one scale. Labels are fiscal years"
                series={companies.map((c) => ({ name: short(c), color: colorOf(c), points: c.periods.map((p) => ({ label: p.label, value: p.metrics.revenue.value })) }))}
              />

              <div>
                <h2 className="mb-3 font-display text-xl text-ink">Side-by-side figures</h2>
                <PeerTable peers={rows} showOrigin={false} />
                <p className="mt-2 text-xs text-muted-foreground">Source: SEC EDGAR XBRL facts from annual filings, retrieved {formatDate(companies[0].retrievedAt)}. Select a column heading to sort.</p>
              </div>

              <div>
                <h2 className="mb-1 font-display text-xl text-ink">Valuation comparison</h2>
                <p className="mb-3 max-w-2xl text-sm text-muted-foreground">
                  {status?.quotes.configured ? "Enter a share price for each company, or look up delayed quotes on the watchlist." : "No price feed is connected, so multiples are unavailable until you enter share prices. Prices you enter are labelled as manual."}
                </p>
                <div className="panel overflow-x-auto">
                  <table className="w-full min-w-max border-collapse text-sm">
                    <caption className="sr-only">Valuation multiples from prices you enter</caption>
                    <thead>
                      <tr className="bg-muted/50 text-xs text-muted-foreground">
                        <th scope="col" className="py-2 pl-4 pr-3 text-left font-medium">Company</th>
                        <th scope="col" className="px-3 py-2 text-left font-medium">Share price (manual)</th>
                        {VALUATION_KEYS.map((k) => <th key={k} scope="col" className="px-3 py-2 text-right font-medium">{METRIC_META[k].label}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {companies.map((c) => {
                        const n = Number(prices[c.identity.id]);
                        const v = computeValuation(c.periods.at(-1), c.sharesOutstanding, n > 0 ? { price: n, currency: c.currency, asOf: new Date().toISOString().slice(0, 10), status: "manual", sourceName: "Entered manually" } : null);
                        return (
                          <tr key={c.identity.id} className="border-t border-hairline">
                            <th scope="row" className="py-2 pl-4 pr-3 text-left font-medium text-ink">{short(c)} <span className="block text-[11px] font-normal text-muted-foreground">{c.periods.at(-1)!.label} basis</span></th>
                            <td className="px-3 py-2">
                              <Input type="number" min="0" step="any" inputMode="decimal" aria-label={`Share price for ${c.identity.name} in ${c.currency}`} value={prices[c.identity.id] ?? ""} onChange={(e) => setPrices((p) => ({ ...p, [c.identity.id]: e.target.value }))} placeholder={c.currency} className={`${inputClass} nums w-28`} />
                            </td>
                            {VALUATION_KEYS.map((k) => (
                              <td key={k} title={v.metrics[k].formula ?? v.metrics[k].note} className={`nums whitespace-nowrap px-3 py-2 text-right ${v.metrics[k].value === null ? "text-xs text-muted-foreground" : ""}`}>
                                {v.metrics[k].value === null ? "Unavailable" : formatPoint(v.metrics[k], METRIC_META[k].kind)}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Multiples combine the price you enter with trailing fiscal-year figures. Hover a cell for its formula.</p>
              </div>

              <div className="panel p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl text-ink">Competitive positioning</h2>
                    <p className="text-sm text-muted-foreground">An AI reading of the figures above. It does not rank the companies as investments.</p>
                  </div>
                  <Button variant="outline" onClick={askInsight} disabled={insight.loading || !status?.gemini.configured}>
                    {insight.loading ? <Spinner /> : <Sparkles />} {insight.data ? "Regenerate" : "Generate AI comparison"}
                  </Button>
                </div>
                {status && !status.gemini.configured && <p className="mt-3 text-sm text-muted-foreground">Unavailable: Gemini is not configured on the server.</p>}
                {insight.error && <Notice tone="error" className="mt-4" title="No comparison was generated">{insight.error}</Notice>}
                {insight.data && (
                  <div className="mt-4 space-y-4">
                    <AiLabel />
                    <p className="max-w-[72ch] text-sm leading-relaxed">{insight.data.summary}</p>
                    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {insight.data.positioning.map((p, i) => (
                        <li key={i} className="rounded-lg border border-hairline p-3.5">
                          <p className="text-sm font-medium text-ink">{p.company}</p>
                          <p className="mt-1 text-sm leading-relaxed">{p.assessment}</p>
                        </li>
                      ))}
                    </ul>
                    {insight.data.caveats.length > 0 && <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">{insight.data.caveats.map((c, i) => <li key={i}>{c}</li>)}</ul>}
                  </div>
                )}
              </div>
            </>
          ) : (
            <Notice tone="warn" title="Not enough data to compare">Fewer than two of the selected companies have structured annual data on SEC EDGAR.</Notice>
          )}
        </div>
      )}
    </div>
  );
}
