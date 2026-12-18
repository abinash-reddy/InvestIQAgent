"use client";

import { cn } from "cn";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileJson, FileSpreadsheet, FileText, Info, MessageSquare, Printer, RefreshCw, Star, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Disclaimer, MetricCard, Notice, StatusTag } from "@/components/app/bits";
import { inputClass } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { computeValuation } from "@/lib/data/calculations";
import { type MetricKey, type RatioKey, type SourceRef, METRIC_META, VALUATION_KEYS } from "@/lib/data/types";
import { exportCsv, exportJson, exportPdf } from "@/lib/export";
import { formatDate, formatDateTime, formatPoint } from "@/lib/format";
import type { ResearchReport, SavedResearch } from "@/lib/research/types";
import { getOne, logActivity, put, remove } from "@/lib/storage/db";
import { useRecord } from "@/lib/storage/hooks";
import { CashFlowChart, MarginChart, RevenueChart } from "./charts";
import { ChatPanel } from "./chat-panel";
import { AiLabel, AiMissing, FinancialTable, InsightList, PeerTable, RiskMatrix, Section } from "./parts";

const TOC = [
  ["summary", "Executive summary"],
  ["overview", "Company overview"],
  ["business", "Business model"],
  ["industry", "Industry analysis"],
  ["performance", "Financial performance"],
  ["trends", "Revenue and profitability"],
  ["balance", "Balance sheet"],
  ["cashflow", "Cash flow"],
  ["valuation", "Valuation"],
  ["competitors", "Competitor comparison"],
  ["growth", "Growth opportunities"],
  ["risks", "Risk assessment"],
  ["bull", "Bull case"],
  ["bear", "Bear case"],
  ["metrics", "Key metrics"],
  ["limitations", "Research limitations"],
  ["sources", "Sources and references"],
] as const;

const SOURCE_KIND: Record<SourceRef["kind"], string> = {
  "sec-xbrl": "SEC structured data",
  "sec-filing": "SEC filing",
  "sec-registry": "SEC registry",
  manual: "User-provided",
  document: "Uploaded document",
  quote: "Market data (delayed)",
  "web-grounding": "Web (Google Search)",
};

function WatchButton({ report }: { report: ResearchReport }) {
  const { item } = useRecord("watchlist", report.company.id);
  const toggle = async () => {
    if (item) {
      await remove("watchlist", item.id);
      toast.success(`Removed ${report.company.name} from the watchlist`);
    } else {
      const c = report.company;
      await put("watchlist", { id: c.id, cik: c.cik, name: c.name, ticker: c.ticker, exchange: c.exchange, addedAt: new Date().toISOString(), lastResearchedAt: report.createdAt, lastResearchId: report.id });
      await logActivity("watchlist", `Added ${c.name} to the watchlist`, "/watchlist");
      toast.success(`Added ${c.name} to the watchlist`);
    }
  };
  return (
    <Button variant="outline" onClick={toggle} aria-pressed={Boolean(item)}>
      <Star className={cn(item && "fill-caution text-caution")} /> {item ? "On watchlist" : "Add to watchlist"}
    </Button>
  );
}

function ExportMenu({ report }: { report: ResearchReport }) {
  const run = async (kind: "PDF" | "CSV" | "JSON", fn: () => void | Promise<void>) => {
    try {
      await fn();
      toast.success(`${kind} exported`);
      logActivity("export", `Exported ${report.company.name} as ${kind}`, `/research/${report.id}`);
    } catch (e) {
      toast.error(`${kind} export failed: ${(e as Error).message}`);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button />}>
        <Download /> Export
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onClick={() => run("PDF", () => exportPdf(report))}>
          <FileText /> PDF research report
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run("CSV", () => exportCsv(report))}>
          <FileSpreadsheet /> CSV financial metrics
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run("JSON", () => exportJson(report))}>
          <FileJson /> JSON research data
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => window.print()}>
          <Printer /> Print report
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ValuationInputs({ saved }: { saved: SavedResearch }) {
  const { report } = saved;
  const current = report.valuation.price;
  const [price, setPrice] = useState(current ? String(current.price) : "");
  const [asOf, setAsOf] = useState(current?.asOf ?? new Date().toISOString().slice(0, 10));
  const apply = async (clear = false) => {
    const n = Number(price);
    if (!clear && (!Number.isFinite(n) || n <= 0)) return toast.error("Enter a share price greater than zero");
    const input = clear ? null : { price: n, currency: report.financials.currency, asOf, status: "manual" as const, sourceName: "Entered manually" };
    const valuation = computeValuation(report.financials.periods.at(-1), report.financials.sharesOutstanding, input);
    const sources = report.sources.filter((s) => s.id !== "price");
    if (input) sources.push({ id: "price", kind: "manual", name: `Share price entered manually (${input.currency} ${input.price})`, retrievedAt: new Date().toISOString(), detail: `As of ${asOf}. Not verified.` });
    const fresh = (await getOne("research", saved.id)) ?? saved;
    await put("research", { ...fresh, updatedAt: new Date().toISOString(), report: { ...fresh.report, valuation, sources } });
    if (clear) setPrice("");
    toast.success(clear ? "Share price removed" : "Valuation multiples recalculated");
  };
  return (
    <form
      data-print="hide"
      className="panel flex flex-wrap items-end gap-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        Share price ({report.financials.currency})
        <Input type="number" inputMode="decimal" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Enter a price" className={cn(inputClass, "nums w-36")} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        Price date
        <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className={cn(inputClass, "nums w-40")} />
      </label>
      <Button type="submit" variant="outline">
        <RefreshCw /> Recalculate multiples
      </Button>
      {current && (
        <Button type="button" variant="ghost" onClick={() => apply(true)}>
          Remove price
        </Button>
      )}
      <p className="basis-full text-xs leading-relaxed text-muted-foreground">InvestIQ AI has no live price feed. A price you enter is labelled as manual and used only to calculate the multiples below.</p>
    </form>
  );
}

function Notes({ saved }: { saved: SavedResearch }) {
  const [notes, setNotes] = useState(saved.notes ?? "");
  const dirty = notes !== (saved.notes ?? "");
  return (
    <div data-print="hide" className="panel p-4">
      <label htmlFor="notes" className="text-sm font-medium text-ink">Your notes</label>
      <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={5000} placeholder="Private notes on this research, saved in this browser." className="mt-2 bg-card dark:bg-input/30" />
      <div className="mt-2 flex justify-end">
        <Button
          variant="outline"
          disabled={!dirty}
          onClick={async () => {
            const fresh = (await getOne("research", saved.id)) ?? saved;
            await put("research", { ...fresh, notes, updatedAt: new Date().toISOString() });
            toast.success("Notes saved");
          }}
        >
          Save notes
        </Button>
      </div>
    </div>
  );
}

export function ReportView({ saved }: { saved: SavedResearch }) {
  const { report } = saved;
  const { company, financials: fin, ai, valuation } = report;
  const [chatOpen, setChatOpen] = useState(false);
  const latest = fin.periods.at(-1);
  const src = (id?: string) => report.sources.find((s) => s.id === id);
  const xbrl = report.sources.find((s) => s.kind === "sec-xbrl" || s.kind === "manual");
  const kpi = (key: MetricKey, growthKey?: RatioKey) =>
    latest && <MetricCard key={key} label={METRIC_META[key].label} dp={latest.metrics[key]} kind={METRIC_META[key].kind} source={src(latest.metrics[key].sourceId) ?? xbrl} delta={growthKey ? { value: latest.ratios[growthKey].value, label: "on prior year" } : undefined} />;
  const ratioCard = (key: RatioKey) => latest && <MetricCard key={key} label={METRIC_META[key].label} dp={latest.ratios[key]} kind={METRIC_META[key].kind} source={xbrl} />;
  const priceSource = report.sources.find((s) => s.id === "price");
  const priceStale = Boolean(ai.financial && priceSource && Date.parse(priceSource.retrievedAt) - Date.parse(report.createdAt) > 60_000);

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-8">
      <article className="min-w-0">
        {/* Header */}
        <header className="mb-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">Investment research report</p>
              <h1 className="mt-1 font-display text-[2rem] leading-[1.1] text-ink sm:text-[2.5rem]">{company.name}</h1>
              <p className="nums mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {company.ticker && <span className="font-medium text-foreground">{company.ticker}{company.exchange ? `, ${company.exchange}` : ""}</span>}
                {company.industry && <span>{company.industry}</span>}
                <span>Generated {formatDateTime(report.createdAt)}</span>
                <span className="capitalize">{report.request.depth} depth</span>
              </p>
            </div>
            <div data-print="hide" className="flex flex-wrap items-center gap-2">
              <Button variant="outline" className="xl:hidden" onClick={() => setChatOpen(true)}>
                <MessageSquare /> Ask assistant
              </Button>
              <WatchButton report={report} />
              <ExportMenu report={report} />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium", ai.status === "complete" ? "bg-positive/12 text-positive" : "bg-caution/12 text-caution")}>
              {ai.status === "complete" ? <CheckCircle2 className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
              {ai.status === "complete" ? "AI analysis complete" : ai.status === "partial" ? "AI analysis partial" : "Data only: no AI analysis"}
            </span>
            {ai.model && <AiLabel model={ai.model} />}
            <span className="rounded-full bg-muted px-2.5 py-1 text-muted-foreground">{company.origin === "sec" ? "Figures: SEC EDGAR filings, historical" : "Figures: entered manually, unverified"}</span>
          </div>
          {ai.status !== "complete" && (
            <Notice tone="warn" className="mt-4" title={ai.status === "unavailable" ? "This report contains sourced data only" : "Some AI sections are missing"}>
              {ai.errors.filter((e) => e.stage !== "grounding").map((e) => e.message).filter((m, i, a) => a.indexOf(m) === i).join(" ") || "AI analysis did not complete."} Nothing has been filled in to replace it.{" "}
              <Link href={`/research/new?${company.cik ? `cik=${company.cik}&ticker=${company.ticker ?? ""}&name=${encodeURIComponent(company.name)}` : ""}`} className="underline underline-offset-2">Run the research again</Link>.
            </Notice>
          )}
          <Disclaimer className="mt-4 rounded-lg border border-hairline bg-muted/40 p-3" />
        </header>

        {/* Contents */}
        <nav data-print="hide" aria-label="Report sections" className="mb-8 flex gap-1.5 overflow-x-auto pb-1">
          {TOC.map(([id, label], i) => (
            <a key={id} href={`#${id}`} className="nums shrink-0 rounded-full border border-hairline px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground">
              {i + 1}. {label}
            </a>
          ))}
        </nav>

        <div className="space-y-10">
          <Section id="summary" n={1} title="Executive summary" aside={ai.synthesis && <AiLabel />}>
            {ai.synthesis ? (
              <>
                <p className="max-w-[72ch] font-display text-[1.15rem] leading-[1.65] text-foreground">{ai.synthesis.executiveSummary}</p>
                {ai.synthesis.keyTakeaways.length > 0 && (
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ai.synthesis.keyTakeaways.map((t, i) => (
                      <li key={i} className="panel p-3.5 text-sm leading-relaxed">{t}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <AiMissing report={report} what="The AI executive summary" />
            )}
            <p className="text-xs text-muted-foreground">Objective: {report.request.objective}. Time horizon: {report.request.timeframe}.</p>
          </Section>

          <Section id="overview" n={2} title="Company overview">
            <dl className="panel grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Legal name", company.name],
                ["Ticker", company.ticker],
                ["Exchange", company.exchange],
                ["Industry (SIC)", company.industry && `${company.industry}${company.sic ? ` (${company.sic})` : ""}`],
                ["Headquarters", company.location],
                ["Fiscal year end", company.fiscalYearEnd && `Month-day ${company.fiscalYearEnd}`],
                ["SEC CIK", company.cik?.replace(/^0+/, "")],
                ["Reporting currency", fin.currency],
              ].map(([k, v]) => (
                <div key={k as string}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className={cn("mt-0.5", v ? "text-foreground" : "text-muted-foreground")}>{v || "Data unavailable"}</dd>
                </div>
              ))}
            </dl>
            <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" /> {report.identificationNote}
            </p>
            {ai.business ? (
              <>
                <p className="max-w-[72ch] text-sm leading-relaxed">{ai.business.overview}</p>
                {ai.business.productsAndServices.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-ink">Products and services</h3>
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {ai.business.productsAndServices.map((p, i) => (
                        <li key={i} className="panel p-3.5">
                          <p className="text-sm font-medium text-ink">{p.name}</p>
                          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{p.description}</p>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-xs text-muted-foreground">{report.filing ? `AI summary of Form ${report.filing.form} filed ${formatDate(report.filing.filed)}.` : "AI general knowledge; no filing text was read."}</p>
                  </div>
                )}
              </>
            ) : (
              <AiMissing report={report} what="The AI business description" />
            )}
          </Section>

          <Section id="business" n={3} title="Business model" aside={ai.business && <AiLabel />}>
            {ai.business ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <InsightList title="How the business works" items={ai.business.businessModel} />
                <InsightList title="Revenue streams" items={ai.business.revenueStreams} />
                <InsightList title="Customer segments" items={ai.business.customerSegments} />
                <div className="space-y-6">
                  <InsightList title="Strengths" items={ai.business.strengths} />
                  <InsightList title="Weaknesses" items={ai.business.weaknesses} />
                </div>
              </div>
            ) : (
              <AiMissing report={report} what="Business model analysis" />
            )}
          </Section>

          <Section id="industry" n={4} title="Industry analysis" aside={ai.business && <AiLabel />}>
            {ai.business ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <InsightList title="Industry dynamics" items={ai.business.industryDynamics} />
                <InsightList title="Competitive positioning" items={ai.business.competitivePositioning} />
              </div>
            ) : (
              <AiMissing report={report} what="Industry analysis" />
            )}
            {ai.recentDevelopments && (
              <div className="panel p-4">
                <h3 className="text-sm font-medium text-ink">Recent developments</h3>
                <p className="mb-2 text-xs text-muted-foreground">AI summary grounded with Google Search. Check each linked source.</p>
                <p className="max-w-[72ch] whitespace-pre-wrap text-sm leading-relaxed">{ai.recentDevelopments.text}</p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {ai.recentDevelopments.sources.map((s, i) => (
                    <li key={i}>
                      <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">
                        {s.title} <ExternalLink className="size-3" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <Section id="performance" n={5} title="Financial performance">
            {latest ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                  {kpi("revenue", "revenueGrowth")}
                  {kpi("netIncome")}
                  {kpi("epsDiluted", "epsGrowth")}
                  {kpi("freeCashFlow")}
                </div>
                {ai.financial ? <p className="max-w-[72ch] text-sm leading-relaxed">{ai.financial.performanceSummary}</p> : <AiMissing report={report} what="Financial commentary" />}
              </>
            ) : (
              <Notice tone="warn" title="Data unavailable">
                No financial statement data could be sourced for this company. {fin.warnings[0]} You can <Link href="/analysis" className="underline underline-offset-2">enter figures manually or upload a report</Link>.
              </Notice>
            )}
          </Section>

          <Section id="trends" n={6} title="Revenue and profitability trends">
            {latest && (
              <>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <RevenueChart fin={fin} />
                  <MarginChart fin={fin} />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {ratioCard("grossMargin")}
                  {ratioCard("operatingMargin")}
                  {ratioCard("netMargin")}
                </div>
              </>
            )}
            <InsightList items={ai.financial?.revenueAndProfitability} />
          </Section>

          <Section id="balance" n={7} title="Balance sheet analysis">
            {latest && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                {kpi("cash")}
                {kpi("totalDebt")}
                {ratioCard("debtToEquity")}
                {ratioCard("currentRatio")}
              </div>
            )}
            <InsightList items={ai.financial?.balanceSheet} />
            {latest && <FinancialTable fin={fin} caption="Balance sheet" metrics={["totalAssets", "currentAssets", "cash", "totalLiabilities", "currentLiabilities", "totalDebt", "equity"]} ratios={["netDebt", "debtToEquity", "currentRatio"]} />}
          </Section>

          <Section id="cashflow" n={8} title="Cash flow analysis">
            {latest && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
                <CashFlowChart fin={fin} />
                <div className="grid content-start gap-3">
                  {kpi("operatingCashFlow")}
                  {ratioCard("fcfMargin")}
                </div>
              </div>
            )}
            <InsightList items={ai.financial?.cashFlow} />
          </Section>

          <Section id="valuation" n={9} title="Valuation analysis">
            {latest && <ValuationInputs saved={saved} />}
            {valuation.price ? (
              <p className="text-sm text-muted-foreground">
                Based on a share price of <span className="nums font-medium text-foreground">{valuation.price.currency} {valuation.price.price}</span> as of {formatDate(valuation.price.asOf)} ({valuation.price.status === "manual" ? "entered manually, unverified" : valuation.price.sourceName}) and {valuation.basisPeriod} figures.
              </p>
            ) : (
              <Notice title="Market multiples: data unavailable">No share price source is connected and no price has been entered, so price-based multiples are not calculated. Nothing has been estimated.</Notice>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {VALUATION_KEYS.map((k) => (
                <MetricCard key={k} label={METRIC_META[k].label} dp={valuation.metrics[k]} kind={METRIC_META[k].kind} />
              ))}
            </div>
            {valuation.notes.length > 0 && (
              <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                {valuation.notes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            )}
            {ai.financial && (
              <div className="panel space-y-4 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-ink">Valuation commentary</h3>
                  <AiLabel />
                </div>
                {priceStale && <p className="text-xs text-caution">This commentary was written before the current share price was entered. Run the research again to refresh it.</p>}
                <p className="max-w-[72ch] text-sm leading-relaxed">{ai.financial.valuation.summary}</p>
                <InsightList items={ai.financial.valuation.points} />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {ai.financial.valuation.assumptions.length > 0 && (
                    <div>
                      <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Assumptions</h4>
                      <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed">{ai.financial.valuation.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
                    </div>
                  )}
                  {ai.financial.valuation.unavailable.length > 0 && (
                    <div>
                      <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Could not be assessed</h4>
                      <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed text-muted-foreground">{ai.financial.valuation.unavailable.map((a, i) => <li key={i}>{a}</li>)}</ul>
                    </div>
                  )}
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Historical valuation ranges are unavailable (no historical price source). This tool does not produce target prices.</p>
          </Section>

          <Section id="competitors" n={10} title="Competitor comparison">
            {report.peerWarnings.map((w, i) => (
              <Notice key={i} tone="warn" title="Compare with care">{w}</Notice>
            ))}
            {report.peers.filter((p) => !p.error).length > 1 ? (
              <>
                <PeerTable peers={report.peers} />
                <p className="text-xs text-muted-foreground">Latest fiscal year for each company, from SEC EDGAR annual filings. Select a column heading to sort.</p>
              </>
            ) : (
              <Notice title="No peer data">
                No competitors with retrievable SEC data were identified. Add competitor tickers when starting research, or use <Link href="/compare" className="underline underline-offset-2">Compare Companies</Link>.
              </Notice>
            )}
            {ai.synthesis?.competitiveComparison && (
              <div>
                <p className="max-w-[72ch] text-sm leading-relaxed">{ai.synthesis.competitiveComparison}</p>
                <p className="mt-1 text-[11px] font-medium text-accent-foreground">AI interpretation of the table above</p>
              </div>
            )}
            {report.unresolvedCompetitors.length > 0 && (
              <div className="text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">Competitors named without data</p>
                <ul className="mt-1 space-y-0.5">{report.unresolvedCompetitors.map((u, i) => <li key={i}>{u.name}: {u.reason}</li>)}</ul>
              </div>
            )}
          </Section>

          <Section id="growth" n={11} title="Growth opportunities" aside={(ai.business || ai.synthesis) && <AiLabel />}>
            {ai.business || ai.synthesis ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <InsightList title="Growth drivers" items={ai.business?.growthDrivers} />
                <InsightList title="Opportunities" items={ai.synthesis?.growthOpportunities} />
              </div>
            ) : (
              <AiMissing report={report} what="Growth analysis" />
            )}
          </Section>

          <Section id="risks" n={12} title="Risk assessment" aside={ai.risks && <AiLabel />}>
            {ai.risks?.risks.length ? <RiskMatrix risks={ai.risks.risks} /> : <AiMissing report={report} what="Risk analysis" />}
          </Section>

          <div className="grid gap-8 border-t border-hairline pt-8 lg:grid-cols-2">
            {(["bull", "bear"] as const).map((side) => {
              const items = side === "bull" ? ai.synthesis?.bullCase : ai.synthesis?.bearCase;
              const Icon = side === "bull" ? TrendingUp : TrendingDown;
              return (
                <section key={side} id={side} aria-labelledby={`${side}-h`} className="scroll-mt-20">
                  <h2 id={`${side}-h`} className="mb-4 flex items-center gap-2.5 font-display text-[1.45rem] text-ink">
                    <span className="nums text-base text-muted-foreground">{side === "bull" ? 13 : 14}</span>
                    {side === "bull" ? "Bull case" : "Bear case"}
                    <Icon className={cn("size-5", side === "bull" ? "text-positive" : "text-negative")} />
                  </h2>
                  {items?.length ? (
                    <ul className="space-y-2.5">
                      {items.map((c, i) => (
                        <li key={i} className={cn("panel border-l-2 p-3.5", side === "bull" ? "border-l-positive" : "border-l-negative")}>
                          <p className="text-sm font-medium text-ink">{c.title}</p>
                          <p className="mt-1 text-sm leading-relaxed text-foreground">{c.argument}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <AiMissing report={report} what={side === "bull" ? "The bull case" : "The bear case"} />
                  )}
                </section>
              );
            })}
            {ai.synthesis && <p className="text-xs text-muted-foreground lg:col-span-2">Both cases are AI-generated arguments for discussion. Neither is a recommendation.</p>}
          </div>

          <Section id="metrics" n={15} title="Key metrics">
            {latest ? (
              <>
                <FinancialTable fin={fin} caption="Income statement" metrics={["revenue", "costOfRevenue", "grossProfit", "operatingIncome", "pretaxIncome", "incomeTax", "netIncome", "epsDiluted", "dilutedShares"]} />
                <FinancialTable fin={fin} caption="Cash flow" metrics={["operatingCashFlow", "capex", "freeCashFlow", "depreciationAmortization"]} />
                <FinancialTable fin={fin} caption="Ratios" ratios={["revenueGrowth", "grossMargin", "operatingMargin", "netMargin", "epsGrowth", "fcfMargin", "roe", "roic"]} />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Shares outstanding: <span className="nums text-foreground">{formatPoint(fin.sharesOutstanding, "shares")}</span>{fin.sharesOutstanding.periodEnd ? ` as of ${formatDate(fin.sharesOutstanding.periodEnd)}` : ""}</span>
                  <StatusTag status="reported" /> <StatusTag status="derived" /> <StatusTag status="manual" /> <StatusTag status="unavailable" />
                </div>
                <p className="text-xs text-muted-foreground">The line under each metric name is its XBRL concept or formula. Hover a cell for its filing. Retrieved {formatDateTime(fin.retrievedAt)}.</p>
              </>
            ) : (
              <Notice title="Data unavailable">No metrics could be sourced.</Notice>
            )}
          </Section>

          <Section id="limitations" n={16} title="Research limitations">
            <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
              {[...(ai.synthesis?.limitations ?? []), ...fin.warnings, ...ai.errors.map((e) => e.message)].filter((m, i, a) => a.indexOf(m) === i).map((l, i) => <li key={i} className="max-w-[72ch]">{l}</li>)}
              <li className="max-w-[72ch]">Figures are historical annual data as reported in filings. They are not real time and do not include events after the latest filing.</li>
            </ul>
            <div className="panel divide-y divide-hairline">
              <p className="px-4 py-2.5 text-sm font-medium text-ink">Automated quality checks</p>
              {report.checks.map((c) => (
                <div key={c.id} className="flex gap-3 px-4 py-2.5 text-sm">
                  {c.status === "pass" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-positive" /> : c.status === "warn" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-caution" /> : <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <div>
                    <p className="font-medium text-foreground">{c.label}</p>
                    <p className="leading-relaxed text-muted-foreground">{c.detail}</p>
                  </div>
                </div>
              ))}
            </div>
            {ai.review && (
              <div className="panel p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-ink">AI reviewer findings</h3>
                  <AiLabel />
                </div>
                <p className="mt-2 max-w-[72ch] text-sm leading-relaxed">{ai.review.overallAssessment}</p>
                {ai.review.issues.length > 0 && (
                  <ul className="mt-3 space-y-2.5">
                    {ai.review.issues.map((it, i) => (
                      <li key={i} className="border-l-2 border-caution/50 pl-3 text-sm leading-relaxed">
                        <p className="text-xs text-muted-foreground"><span className="font-medium capitalize text-foreground">{it.type.replace(/_/g, " ")}</span>, {it.severity} severity, {it.section}</p>
                        <p>{it.description}</p>
                        {it.suggestion && <p className="text-muted-foreground">{it.suggestion}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Section>

          <Section id="sources" n={17} title="Sources and references">
            <ol className="panel divide-y divide-hairline">
              {report.sources.map((s, i) => (
                <li key={s.id} className="flex gap-3 px-4 py-3 text-sm">
                  <span className="nums w-5 shrink-0 text-right text-muted-foreground">{i + 1}</span>
                  <div className="min-w-0">
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-start gap-1.5 font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-primary">
                        <span className="break-words">{s.name}</span> <ExternalLink className="mt-1 size-3 shrink-0" />
                      </a>
                    ) : (
                      <p className="font-medium text-foreground">{s.name}</p>
                    )}
                    {s.detail && <p className="leading-relaxed text-muted-foreground">{s.detail}</p>}
                    <p className="mt-0.5 text-xs text-muted-foreground">{SOURCE_KIND[s.kind]}. Retrieved {formatDateTime(s.retrievedAt)}</p>
                  </div>
                </li>
              ))}
            </ol>
            {fin.filings.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-medium text-ink">Latest filings</h3>
                <ul className="flex flex-wrap gap-2">
                  {fin.filings.slice(0, 8).map((f) => (
                    <li key={f.accession}>
                      <a href={f.url} target="_blank" rel="noreferrer" className="nums inline-flex items-center gap-1.5 rounded-full border border-hairline px-3 py-1.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground">
                        <span className="font-medium text-foreground">{f.form}</span> filed {formatDate(f.filed)} <ExternalLink className="size-3" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <Notes saved={saved} />
          <Disclaimer className="border-t border-hairline pt-6" />
        </div>
      </article>

      <aside data-print="hide" className="hidden xl:block">
        <div className="panel sticky top-[4.5rem] flex h-[calc(100dvh-6rem)] flex-col overflow-hidden">
          <ChatPanel saved={saved} className="h-full" />
        </div>
      </aside>

      <Sheet open={chatOpen} onOpenChange={setChatOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
          <SheetTitle className="sr-only">Research assistant</SheetTitle>
          <SheetDescription className="sr-only">Ask questions about this report</SheetDescription>
          <ChatPanel saved={saved} className="h-full pt-8" />
        </SheetContent>
      </Sheet>
    </div>
  );
}
