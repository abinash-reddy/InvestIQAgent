"use client";

import { cn } from "cn";
import { motion, useReducedMotion } from "framer-motion";
import { BookOpen, Calculator, Check, ChevronDown, FileJson, FileSpreadsheet, FileText, Menu, Printer, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Disclaimer, Wordmark } from "@/components/app/bits";
import { RiskMatrix } from "@/components/report/parts";
import { buttonVariants } from "@/components/ui/button";
import type { RiskAnalysis } from "@/lib/ai/schemas";
import { STAGES } from "@/lib/research/types";
import { LiveComparison, LiveFinancials } from "./live";

const NAV = [
  ["#workflow", "Workflow"],
  ["#capabilities", "Capabilities"],
  ["#agent", "How it works"],
  ["#reports", "Reports"],
  ["#faq", "FAQ"],
] as const;

const EXAMPLE = "Analyze NVIDIA for a long-term fundamental research perspective.";
const startHref = "/research/new";

function Nav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="glass sticky top-0 z-50 border-x-0 border-t-0">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5">
        <Wordmark />
        <nav aria-label="Page sections" className="ml-4 hidden items-center gap-1 md:flex">
          {NAV.map(([href, label]) => (
            <a key={href} href={href} className="rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/dashboard" className={cn(buttonVariants({ variant: "ghost" }), "hidden h-9 px-3 sm:inline-flex")}>
            Open workspace
          </Link>
          <Link href={startHref} className={cn(buttonVariants(), "h-9 px-3.5")}>
            Start Researching
          </Link>
          <button type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-9 place-items-center rounded-lg text-foreground hover:bg-muted md:hidden">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {open && (
        <nav aria-label="Page sections" className="border-t border-hairline px-5 py-3 md:hidden">
          {[...NAV, ["/dashboard", "Open workspace"] as const].map(([href, label]) => (
            <a key={href} href={href} onClick={() => setOpen(false)} className="block rounded-md px-2 py-2.5 text-sm text-foreground hover:bg-muted">
              {label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

/** The hero's product preview: the report's anatomy, drawn with the app's own tokens. Sample content is labelled. */
function HeroPreview() {
  const reduce = useReducedMotion();
  const item = (i: number) => (reduce ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.25 + i * 0.09, duration: 0.5, ease: [0.2, 0.7, 0.2, 1] as const } });
  const kpis = [
    { label: "Revenue", value: "$48.2B", delta: "▲ 12.4%", src: "Form 10-K, filed 14 Feb", tag: "Reported" },
    { label: "Operating margin", value: "27.9%", delta: null, src: "Operating income ÷ Revenue", tag: "Calculated" },
    { label: "Price to earnings", value: "Data unavailable", delta: null, src: "No share price source connected", tag: "Unavailable" },
  ];
  const bars = [38, 46, 52, 61, 74];
  return (
    <div className="relative">
      <div aria-hidden="true" className="absolute -inset-x-10 -top-10 bottom-0 rounded-[3rem] bg-[radial-gradient(ellipse_at_top,var(--glow),transparent_65%)]" />
      <div className="glass relative overflow-hidden rounded-2xl shadow-2xl shadow-black/30" role="img" aria-label="Sample research report showing sourced financial figures, a revenue chart and the research stages">
        <div className="flex items-center gap-2 border-b border-hairline px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-muted-foreground/30" />
          <span className="size-2.5 rounded-full bg-muted-foreground/30" />
          <span className="size-2.5 rounded-full bg-muted-foreground/30" />
          <span className="ml-3 truncate text-xs text-muted-foreground">Research report</span>
          <span className="ml-auto rounded-full border border-caution/40 px-2 py-0.5 text-[10.5px] font-medium text-caution">Sample layout, illustrative figures</span>
        </div>
        <div className="grid gap-px bg-hairline lg:grid-cols-[1fr_15rem]">
          <div className="space-y-4 bg-card/80 p-4 sm:p-5">
            <motion.div {...item(0)}>
              <p className="text-xs text-muted-foreground">Investment research report</p>
              <p className="font-display text-2xl text-ink">Example Industries Inc.</p>
            </motion.div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {kpis.map((k, i) => (
                <motion.div key={k.label} {...item(i + 1)} className="rounded-lg border border-hairline bg-background/50 p-3">
                  <p className="text-[11px] text-muted-foreground">{k.label}</p>
                  <p className={cn("nums mt-1.5", k.tag === "Unavailable" ? "text-xs leading-snug text-muted-foreground" : "font-display text-[1.4rem] leading-none text-ink")}>{k.value}</p>
                  {k.delta && <p className="nums mt-1 text-[11px] font-medium text-positive">{k.delta}</p>}
                  <div className="mt-2 border-t border-hairline pt-1.5">
                    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", k.tag === "Reported" ? "bg-fact/12 text-fact" : k.tag === "Calculated" ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground")}>{k.tag}</span>
                    <p className="mt-1.5 text-[10.5px] leading-snug text-muted-foreground">{k.src}</p>
                  </div>
                </motion.div>
              ))}
            </div>
            <motion.div {...item(4)} className="rounded-lg border border-hairline bg-background/50 p-3">
              <p className="text-[11px] text-muted-foreground">Revenue by fiscal year</p>
              <div className="mt-3 flex h-24 items-end gap-3 border-b border-hairline px-1">
                {bars.map((h, i) => (
                  <motion.div key={i} className="flex-1 rounded-t bg-series-1" initial={reduce ? false : { height: 0 }} animate={{ height: `${h}%` }} transition={{ delay: 0.7 + i * 0.07, duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }} />
                ))}
              </div>
              <div className="nums mt-1 flex gap-3 px-1 text-[10px] text-muted-foreground">
                {["FY21", "FY22", "FY23", "FY24", "FY25"].map((y) => <span key={y} className="flex-1 text-center">{y}</span>)}
              </div>
            </motion.div>
            <motion.div {...item(5)} className="border-l-2 border-primary/50 pl-3">
              <p className="text-[12.5px] leading-relaxed text-foreground">Margin expansion came mainly from mix shift toward higher-priced products, according to management's discussion.</p>
              <p className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-fact"><BookOpen className="size-3" /> From filing <span className="font-normal text-muted-foreground">Form 10-K, Item 7</span></p>
            </motion.div>
          </div>
          <div className="hidden bg-card/80 p-4 lg:block">
            <p className="mb-2 text-[11px] font-medium text-muted-foreground">Research stages</p>
            <ol className="space-y-1.5">
              {STAGES.map((s, i) => (
                <motion.li key={s.id} {...item(i * 0.6 + 2)} className="flex items-center gap-2 text-[11.5px] text-foreground">
                  <span className="grid size-4 shrink-0 place-items-center rounded-full bg-positive/15 text-positive"><Check className="size-2.5" /></span>
                  <span className="truncate">{s.label}</span>
                </motion.li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionHead({ title, children, className }: { title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-10 max-w-2xl", className)}>
      <h2 className="font-display text-[2rem] leading-[1.12] text-ink sm:text-[2.6rem]">{title}</h2>
      {children && <p className="mt-4 text-[17px] leading-relaxed text-muted-foreground">{children}</p>}
    </div>
  );
}

const CAPABILITIES = [
  ["Company research agent", "A ten-stage workflow that identifies the company, pulls its filings, analyses the business and writes a structured report."],
  ["Financial statement analysis", "Up to ten fiscal years of revenue, profit, balance sheet and cash flow, with growth, margins, returns and leverage calculated for you."],
  ["Competitor comparison", "Two to five companies side by side, with warnings when fiscal periods or currencies do not line up."],
  ["Risk assessment", "Business, financial, competitive, regulatory, industry, market and governance risks, drawn from the company's own risk factors."],
  ["Document analysis", "Upload an annual report or presentation and ask questions. Answers cite the page and quote they rely on."],
  ["Research assistant", "Ask follow-up questions beside any report. Sourced facts and AI interpretation are marked separately."],
  ["Watchlist", "Follow companies, keep notes and see when you last researched each one."],
  ["Exports", "Take a report with you as a formatted PDF, a metrics CSV with provenance columns, raw JSON or a clean printout."],
];

const SAMPLE_RISKS: RiskAnalysis["risks"] = [
  { category: "competitive", title: "Customer concentration", description: "A small number of customers account for a large share of revenue, so losing one would be felt immediately.", likelihood: "medium", impact: "high", basis: "filing", reference: "Form 10-K, Item 1A" },
  { category: "regulatory", title: "Export controls", description: "New licensing requirements could restrict sales into some markets.", likelihood: "high", impact: "medium", basis: "filing", reference: "Form 10-K, Item 1A" },
  { category: "financial", title: "Rising inventory commitments", description: "Purchase obligations have grown faster than revenue, raising the cost of a demand slowdown.", likelihood: "low", impact: "high", basis: "reported_data", reference: "Balance sheet, latest two fiscal years" },
  { category: "industry", title: "Cyclical demand", description: "The industry has a history of sharp inventory corrections after periods of fast growth.", likelihood: "medium", impact: "medium", basis: "ai_interpretation", reference: "" },
];

const FAQ = [
  ["Is InvestIQ AI financial advice?", "No. It is a research and education tool. It does not recommend buying or selling any security, does not produce price targets and cannot place trades. Use it to understand a company faster, then verify with primary sources and a qualified professional."],
  ["Where do the financial figures come from?", "From SEC EDGAR: the company registry, annual filings and the structured XBRL data companies submit with them. Each figure records its reporting period, filing, XBRL concept and the date it was retrieved. You can also enter figures yourself or upload documents, and those are labelled as such."],
  ["Does it show real-time share prices?", "No. No live price feed is connected, and the app says so wherever a price would appear. You can enter a share price to calculate valuation multiples, or connect an optional delayed-quote provider. Prices are always labelled manual or delayed."],
  ["Which companies are covered?", "Companies that file with the US Securities and Exchange Commission, including many foreign companies that file annual reports there. For any other company, enter its figures manually or upload its annual report."],
  ["What does Gemini do, and what does it not do?", "Gemini reads the retrieved figures and filing text and writes the analysis: business model, financial commentary, risks, bull and bear cases, and a review of its own draft. It does not supply the numbers. If Gemini is unavailable, you still get the sourced data, ratios and charts, and the report states that the AI sections are missing."],
  ["Can the AI be wrong?", "Yes. Every AI statement is tagged as coming from the filing, from reported data or as AI interpretation. Each report also runs automated checks, including whether the figures quoted in the AI text match the source data, and lists what it could not verify."],
  ["Where is my research stored?", "In your browser only. There is no account and nothing is uploaded to a database. You can export or delete everything from Settings."],
];

export function Landing() {
  return (
    <div className="relative overflow-x-clip">
      <Nav />

      {/* Hero */}
      <section className="relative">
        <div aria-hidden="true" className="ledger absolute inset-0 -z-10" />
        <div className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center lg:gap-10 lg:pb-28 lg:pt-24">
          <div>
            <h1 className="font-display text-[2.9rem] leading-[1.02] text-ink sm:text-[4.1rem]">
              Research Smarter.
              <br />
              Invest With Clarity.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">An AI-powered investment research assistant that transforms company data into structured financial insights.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={startHref} className={cn(buttonVariants({ size: "lg" }), "h-12 px-6 text-[15px]")}>
                <Sparkles /> Start Researching
              </Link>
              <a href="#capabilities" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 px-6 text-[15px]")}>
                Explore Features
              </a>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">No sign-up. Figures from SEC filings, analysis by Google Gemini, every number traced to its source.</p>
          </div>
          <HeroPreview />
        </div>
      </section>

      {/* Workflow */}
      <section id="workflow" className="border-t border-hairline">
        <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
          <SectionHead title="Numbers first. Narrative second.">A language model is not a data provider. InvestIQ AI looks the figures up, shows where each one came from, and only then asks the model what they mean.</SectionHead>
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center">
            <ol className="space-y-8">
              {[
                ["Figures come from filings", "Revenue, earnings, debt and cash flow are read from the structured data companies file with the SEC. Nothing is recalled from a model's memory."],
                ["Calculations show their work", "Margins, growth rates, returns and valuation multiples are computed in code. The formula and its inputs sit next to each result, and missing inputs mean no result."],
                ["AI opinion is labelled", "Analysis is tagged as stated in the filing, derived from reported data or AI interpretation, so you always know which kind of claim you are reading."],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-5">
                  <span className="nums grid size-9 shrink-0 place-items-center rounded-full border border-primary/50 font-display text-lg text-ink">{i + 1}</span>
                  <div>
                    <h3 className="text-lg font-medium text-ink">{t}</h3>
                    <p className="mt-1.5 leading-relaxed text-muted-foreground">{d}</p>
                  </div>
                </li>
              ))}
            </ol>
            {/* Anatomy of a figure */}
            <div className="panel p-6 sm:p-8">
              <p className="text-sm text-muted-foreground">Anatomy of a figure in a report</p>
              <div className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-[auto_1fr] sm:items-center">
                <p className="nums font-display text-6xl leading-none text-ink">$48.2B</p>
                <dl className="space-y-2.5 text-sm">
                  {[
                    ["Value and unit", "48,214 USD millions"],
                    ["Reporting period", "FY2025, ended 31 Dec 2025"],
                    ["Source", "Form 10-K, us-gaap:Revenues"],
                    ["Status", "Reported (historical)"],
                    ["Retrieved", "Date the app fetched it"],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-baseline gap-3 border-b border-hairline pb-2.5 last:border-0">
                      <dt className="w-32 shrink-0 text-muted-foreground">{k}</dt>
                      <dd className="nums text-foreground">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="mt-5 text-xs text-muted-foreground">Illustrative figure. In a real report each line links to the filing.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section id="capabilities" className="border-t border-hairline bg-card/40">
        <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
          <SectionHead title="Everything a first read of a company needs">From a ticker to a structured report, with the tools to question it afterwards.</SectionHead>
          <dl className="grid gap-px overflow-hidden rounded-2xl border border-hairline bg-hairline sm:grid-cols-2 lg:grid-cols-4">
            {CAPABILITIES.map(([t, d], i) => (
              <div key={t} className={cn("bg-card p-6", i === 0 && "sm:col-span-2 lg:row-span-1")}>
                <dt className={cn("font-medium text-ink", i === 0 ? "font-display text-2xl" : "text-[17px]")}>{t}</dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{d}</dd>
              </div>
            ))}
            <div className="hidden bg-card p-6 lg:col-span-2 lg:block">
              <p className="text-[15px] leading-relaxed text-muted-foreground">All of it runs with one credential: a Google Gemini API key on the server. Financial data needs no key at all.</p>
            </div>
          </dl>
        </div>
      </section>

      {/* Agent */}
      <section id="agent" className="border-t border-hairline">
        <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
          <SectionHead title="How the research agent works">Ten stages run in order. Half of them never touch a language model: they look things up and calculate. The other half reason over what was found.</SectionHead>
          <ol className="grid gap-x-10 gap-y-0 md:grid-cols-2">
            {[
              "Reads your request and extracts the company, objective, time horizon and depth.",
              "Confirms the company against the SEC registry. If several match, it asks you instead of guessing.",
              "Collects financial statements, the filing list and the latest annual report text.",
              "Analyses the business model, revenue streams, customers and industry from the filing.",
              "Interprets growth, margins, cash flow, debt and returns using pre-calculated ratios.",
              "Calculates valuation multiples when a share price is available, and says so when it is not.",
              "Pulls the same data for competitors and lines the periods up.",
              "Identifies risks by category, grounded in the company's own risk factors.",
              "Reviews its own draft for unsupported claims, mismatched periods and missing citations.",
              "Assembles the report with sources, limitations and automated quality checks.",
            ].map((text, i) => {
              const s = STAGES[i];
              return (
                <li key={s.id} className="flex gap-4 border-t border-hairline py-5">
                  <span className="nums w-7 shrink-0 font-display text-2xl leading-none text-muted-foreground">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium text-ink">{s.label}</h3>
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", s.ai ? "bg-accent text-accent-foreground" : "bg-fact/12 text-fact")}>
                        {s.ai ? <Sparkles className="size-3" /> : <Calculator className="size-3" />}
                        {s.ai ? "Gemini" : "Lookup and calculation"}
                      </span>
                    </div>
                    <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{text}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Research example */}
      <section className="border-t border-hairline bg-card/40">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-2 lg:py-28">
          <div>
            <SectionHead title="One sentence in. A seventeen-section report out." className="mb-8">Ask in plain language. The agent works out what you mean and tells you what it found, what it calculated and what it could not establish.</SectionHead>
            <div className="panel p-4">
              <p className="text-xs text-muted-foreground">Example request</p>
              <p className="mt-2 font-display text-xl leading-snug text-ink">"{EXAMPLE}"</p>
              <Link href={`${startHref}?q=${encodeURIComponent(EXAMPLE)}`} className={cn(buttonVariants(), "mt-4 h-10 px-4")}>
                <Sparkles /> Run this research
              </Link>
            </div>
          </div>
          <ol className="grid content-start gap-x-8 sm:grid-cols-2">
            {["Executive summary", "Company overview", "Business model", "Industry analysis", "Financial performance", "Revenue and profitability trends", "Balance sheet analysis", "Cash flow analysis", "Valuation analysis", "Competitor comparison", "Growth opportunities", "Risk assessment", "Bull case", "Bear case", "Key metrics", "Research limitations", "Sources and references"].map((s, i) => (
              <li key={s} className="flex items-baseline gap-3 border-b border-hairline py-2.5 text-[15px]">
                <span className="nums w-5 shrink-0 text-right text-sm text-muted-foreground">{i + 1}</span>
                <span className="text-foreground">{s}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Financial analysis preview */}
      <section className="border-t border-hairline">
        <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
          <SectionHead title="Financial analysis you can check">These charts are live. They are the report's own components, drawing figures fetched from SEC EDGAR as you read this.</SectionHead>
          <LiveFinancials />
        </div>
      </section>

      {/* Comparison preview */}
      <section className="border-t border-hairline bg-card/40">
        <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
          <SectionHead title="Competitors on the same footing">The comparison uses each company's latest annual filing and names the fiscal period beside every row, so you never compare different years without knowing it.</SectionHead>
          <LiveComparison />
        </div>
      </section>

      {/* Risk preview */}
      <section className="border-t border-hairline">
        <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
          <SectionHead title="Risk, mapped and attributed">Each risk is placed by likelihood and impact, and marked with where it came from: the company's own filing, its reported numbers or the model's judgement.</SectionHead>
          <p className="mb-4 inline-block rounded-full border border-caution/40 px-3 py-1 text-xs font-medium text-caution">Sample output for a fictional company</p>
          <RiskMatrix risks={SAMPLE_RISKS} />
        </div>
      </section>

      {/* Reports */}
      <section id="reports" className="border-t border-hairline bg-card/40">
        <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
          <SectionHead title="Reports that leave the app intact">Sources, periods and the disclaimer travel with every export.</SectionHead>
          <div className="grid gap-px overflow-hidden rounded-2xl border border-hairline bg-hairline sm:grid-cols-2 lg:grid-cols-4">
            {[
              [FileText, "PDF research report", "A formatted document with tables for metrics, ratios, peers, risks and the full source list."],
              [FileSpreadsheet, "CSV financial metrics", "One row per metric per period, with unit, status, XBRL concept, filing date, formula and source link."],
              [FileJson, "JSON research data", "The complete structured report, ready for your own tools or a future database."],
              [Printer, "Printable report", "A clean print layout straight from the browser, charts included."],
            ].map(([Icon, t, d]) => {
              const I = Icon as typeof FileText;
              return (
                <div key={t as string} className="bg-card p-6">
                  <I className="size-5 text-primary" />
                  <h3 className="mt-4 text-[17px] font-medium text-ink">{t as string}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{d as string}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-hairline">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:py-28">
          <SectionHead title="Questions worth asking first" className="mb-0" />
          <div className="divide-y divide-hairline border-y border-hairline">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-[17px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {q}
                  <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p className="max-w-[68ch] pb-6 leading-relaxed text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="border-t border-hairline">
        <div className="relative mx-auto max-w-6xl px-5 py-24 text-center lg:py-32">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-full bg-[radial-gradient(ellipse_60%_60%_at_50%_0%,var(--glow),transparent)]" />
          <h2 className="mx-auto max-w-3xl font-display text-[2.4rem] leading-[1.08] text-ink sm:text-[3.4rem]">Start with a company you think you already understand.</h2>
          <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">See what its filings say, what the numbers add up to, and what is still unknown.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link href={startHref} className={cn(buttonVariants({ size: "lg" }), "h-12 px-6 text-[15px]")}>
              <Sparkles /> Start Researching
            </Link>
            <Link href="/dashboard" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 px-6 text-[15px]")}>
              Open the workspace
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-hairline bg-card/40">
        <div className="mx-auto max-w-6xl px-5 py-12">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
            <div>
              <Wordmark />
              <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">Investment research with sources. Built on SEC EDGAR data and Google Gemini.</p>
            </div>
            {[
              ["Product", [["/research/new", "New research"], ["/compare", "Compare companies"], ["/watchlist", "Watchlist"], ["/reports", "Reports"]]],
              ["Tools", [["/analysis", "Document analysis"], ["/analysis", "Manual financial data"], ["/dashboard", "Workspace overview"], ["/settings", "Settings"]]],
              ["Learn", [["#workflow", "Research workflow"], ["#agent", "How the agent works"], ["#faq", "FAQ"], ["https://www.sec.gov/edgar/search-and-access", "About SEC EDGAR"]]],
            ].map(([title, links]) => (
              <nav key={title as string} aria-label={title as string}>
                <p className="text-sm font-medium text-ink">{title as string}</p>
                <ul className="mt-3 space-y-2">
                  {(links as string[][]).map(([href, label]) => (
                    <li key={label}>
                      {href.startsWith("/") ? (
                        <Link href={href} className="text-sm text-muted-foreground hover:text-foreground">{label}</Link>
                      ) : (
                        <a href={href} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})} className="text-sm text-muted-foreground hover:text-foreground">{label}</a>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <Disclaimer className="mt-10 max-w-4xl border-t border-hairline pt-6" />
          <p className="mt-4 text-xs text-muted-foreground">InvestIQ AI is not a registered investment adviser or broker-dealer and does not execute trades. Not affiliated with the U.S. Securities and Exchange Commission or Google.</p>
        </div>
      </footer>
    </div>
  );
}
