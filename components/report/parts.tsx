"use client";

import { cn } from "cn";
import { ArrowDown, ArrowUp, ArrowUpDown, BookOpen, Calculator, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import type { Insight, RiskAnalysis } from "@/lib/ai/schemas";
import { type CompanyFinancials, type DataPoint, type MetricKey, type RatioKey, METRIC_META } from "@/lib/data/types";
import { formatDate, formatPoint } from "@/lib/format";
import { PEER_METRICS, PEER_RATIOS, type PeerRow, type ResearchReport } from "@/lib/research/types";

export function Section({ id, n, title, children, aside }: { id: string; n: number; title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 border-t border-hairline pt-8 first:border-0 first:pt-0">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={`${id}-h`} className="font-display text-[1.45rem] leading-tight text-ink">
          <span className="nums mr-2.5 text-base text-muted-foreground">{n}</span>
          {title}
        </h2>
        {aside}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

const BASIS_META = {
  filing: { label: "From filing", icon: BookOpen, cls: "text-fact" },
  reported_data: { label: "From reported data", icon: Calculator, cls: "text-fact" },
  ai_interpretation: { label: "AI interpretation", icon: Sparkles, cls: "text-accent-foreground" },
} as const;

export function BasisTag({ basis, reference }: { basis: Insight["basis"]; reference?: string }) {
  const m = BASIS_META[basis];
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", m.cls)}>
      <m.icon className="size-3" />
      {m.label}
      {reference && <span className="font-normal text-muted-foreground">{reference}</span>}
    </span>
  );
}

export function InsightList({ title, items }: { title?: string; items?: Insight[] }) {
  if (!items?.length) return null;
  return (
    <div>
      {title && <h3 className="mb-2 text-sm font-medium text-ink">{title}</h3>}
      <ul className="space-y-2.5">
        {items.map((it, i) => (
          <li key={i} className="border-l-2 border-border pl-3.5">
            <p className="max-w-[72ch] text-sm leading-relaxed text-foreground">{it.text}</p>
            <BasisTag basis={it.basis} reference={it.reference} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Shown wherever an AI section is absent, with the real reason. */
export function AiMissing({ report, what }: { report: ResearchReport; what: string }) {
  const first = report.ai.errors.find((e) => e.stage !== "grounding");
  // The report header explains the cause once; sections just mark the gap.
  return (
    <p className="flex items-start gap-2 rounded-lg border border-dashed border-border px-3.5 py-2.5 text-sm text-muted-foreground" title={first?.message}>
      <Sparkles className="mt-0.5 size-3.5 shrink-0" />
      <span>
        <span className="text-foreground">{what} was not generated.</span> {report.ai.status === "unavailable" ? "AI analysis was unavailable for this report." : (first?.message ?? "This AI stage did not complete.")}
      </span>
    </p>
  );
}

export function AiLabel({ model }: { model?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-foreground">
      <Sparkles className="size-3" /> AI-generated{model ? ` by ${model}` : ""}
    </span>
  );
}

export function FinancialTable({ fin, metrics = [], ratios = [], caption }: { fin: CompanyFinancials; metrics?: MetricKey[]; ratios?: RatioKey[]; caption: string }) {
  const periods = fin.periods;
  if (!periods.length) return null;
  const row = (key: MetricKey | RatioKey, get: (i: number) => DataPoint) => {
    const meta = METRIC_META[key];
    const sample = periods.map((_, i) => get(i)).find((d) => d.value !== null) ?? get(periods.length - 1);
    return (
      <tr key={key} className="border-t border-hairline">
        <th scope="row" className="sticky left-0 z-10 max-w-52 bg-card py-2 pl-4 pr-3 text-left font-normal text-foreground">
          {meta.label}
          <span className="block text-[11px] leading-tight text-muted-foreground">{sample.formula ?? (sample.tag ? sample.tag.replace("us-gaap:", "").replace("ifrs-full:", "") : sample.status === "manual" ? "Entered manually" : "")}</span>
        </th>
        {periods.map((p, i) => {
          const dp = get(i);
          return (
            <td key={p.label} title={dp.value === null ? dp.note : `${meta.label} ${p.label}: ${dp.status}${dp.form ? `, Form ${dp.form} filed ${dp.filed}` : ""}`} className={cn("nums whitespace-nowrap px-3 py-2 text-right", dp.value === null ? "text-xs text-muted-foreground" : "text-foreground")}>
              {dp.value === null ? "Unavailable" : formatPoint(dp, meta.kind)}
            </td>
          );
        })}
      </tr>
    );
  };
  return (
    <div className="panel overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="bg-muted/50 text-xs text-muted-foreground">
              <th scope="col" className="sticky left-0 z-10 bg-muted py-2 pl-4 pr-3 text-left font-medium">
                {caption} <span className="font-normal">({fin.currency})</span>
              </th>
              {periods.map((p) => (
                <th key={p.label} scope="col" className="px-3 py-2 text-right font-medium">
                  {p.label}
                  <span className="block font-normal">ended {formatDate(p.periodEnd)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map((k) => row(k, (i) => periods[i].metrics[k]))}
            {ratios.map((k) => row(k, (i) => periods[i].ratios[k]))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const PEER_COLS = [...PEER_METRICS, ...PEER_RATIOS];

export function PeerTable({ peers, showOrigin = true }: { peers: PeerRow[]; showOrigin?: boolean }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const rows = useMemo(() => {
    const list = peers.filter((p) => !p.error);
    if (!sort) return list;
    return [...list].sort((a, b) => {
      const x = a.values[sort.key]?.value ?? null;
      const y = b.values[sort.key]?.value ?? null;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x - y) * sort.dir;
    });
  }, [peers, sort]);
  return (
    <div className="panel overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-sm">
          <caption className="sr-only">Competitor comparison, latest fiscal year for each company</caption>
          <thead>
            <tr className="bg-muted/50 text-xs text-muted-foreground">
              <th scope="col" className="sticky left-0 z-10 bg-muted py-2 pl-4 pr-3 text-left font-medium">Company</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Fiscal period</th>
              {PEER_COLS.map((k) => {
                const on = sort?.key === k;
                return (
                  <th key={k} scope="col" aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className="px-1 py-1 text-right font-medium">
                    <button type="button" onClick={() => setSort(on ? (sort.dir === -1 ? { key: k, dir: 1 } : null) : { key: k, dir: -1 })} className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-muted hover:text-foreground">
                      {METRIC_META[k].label}
                      {on ? sort.dir === -1 ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" /> : <ArrowUpDown className="size-3 opacity-50" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.identity.id} className={cn("border-t border-hairline", p.origin === "subject" && "bg-accent/40")}>
                <th scope="row" className={cn("sticky left-0 z-10 py-2 pl-4 pr-3 text-left font-normal", p.origin === "subject" ? "bg-accent" : "bg-card")}>
                  <span className="font-medium text-ink">{p.identity.ticker ?? p.identity.name}</span>
                  <span className="block max-w-44 truncate text-[11px] text-muted-foreground">
                    {p.identity.name}
                    {!showOrigin ? "" : p.origin === "ai" ? " (AI-suggested peer)" : p.origin === "user" ? " (your pick)" : ""}
                  </span>
                </th>
                <td className="nums whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
                  {p.periodLabel}
                  <span className="block">ended {formatDate(p.periodEnd)}</span>
                  <span className="block">{p.currency}</span>
                </td>
                {PEER_COLS.map((k) => {
                  const dp = p.values[k];
                  return (
                    <td key={k} title={dp?.value === null ? dp.note : undefined} className={cn("nums whitespace-nowrap px-3 py-2 text-right", dp?.value === null && "text-xs text-muted-foreground")}>
                      {dp?.value === null ? "Unavailable" : formatPoint(dp, METRIC_META[k].kind)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const LEVELS = ["low", "medium", "high"] as const;
const LEVEL_LABEL = { low: "Low", medium: "Medium", high: "High" };
const severity = (l: number, i: number) => (l + i >= 3 ? "bg-negative/18 border-negative/30" : l + i === 2 ? "bg-caution/15 border-caution/30" : "bg-muted/60 border-hairline");

/** Likelihood against impact. Each risk is a numbered chip; the list below carries the detail. */
export function RiskMatrix({ risks }: { risks: RiskAnalysis["risks"] }) {
  const [active, setActive] = useState<number | null>(null);
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="panel p-4">
        <p className="mb-3 text-sm font-medium text-ink">Risk matrix</p>
        <div className="grid grid-cols-[auto_1fr_1fr_1fr] gap-1.5" role="img" aria-label="Risk matrix: likelihood on the vertical axis, impact on the horizontal axis">
          {[...LEVELS].reverse().map((like) => (
            <div key={like} className="contents">
              <div className="flex w-14 items-center justify-end pr-1 text-[11px] text-muted-foreground">{LEVEL_LABEL[like]}</div>
              {LEVELS.map((imp) => (
                <div key={imp} className={cn("flex min-h-16 flex-wrap content-start gap-1 rounded-md border p-1.5", severity(LEVELS.indexOf(like), LEVELS.indexOf(imp)))}>
                  {risks.map((r, idx) =>
                    r.likelihood === like && r.impact === imp ? (
                      <button
                        key={idx}
                        type="button"
                        onMouseEnter={() => setActive(idx)}
                        onMouseLeave={() => setActive(null)}
                        onFocus={() => setActive(idx)}
                        onBlur={() => setActive(null)}
                        onClick={() => document.getElementById(`risk-${idx}`)?.scrollIntoView({ block: "center", behavior: "smooth" })}
                        aria-label={`Risk ${idx + 1}: ${r.title}`}
                        className={cn("nums grid size-6 place-items-center rounded-full border border-foreground/20 bg-card text-[11px] font-semibold text-ink transition-transform", active === idx && "scale-125 border-primary bg-primary text-primary-foreground")}
                      >
                        {idx + 1}
                      </button>
                    ) : null,
                  )}
                </div>
              ))}
            </div>
          ))}
          <div />
          {LEVELS.map((imp) => (
            <div key={imp} className="pt-0.5 text-center text-[11px] text-muted-foreground">{LEVEL_LABEL[imp]}</div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
          <span>Vertical: likelihood</span>
          <span>Horizontal: impact</span>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Likelihood and impact ratings are AI opinion, not measured probabilities.</p>
      </div>
      <ol className="space-y-2">
        {risks.map((r, idx) => (
          <li key={idx} id={`risk-${idx}`} onMouseEnter={() => setActive(idx)} onMouseLeave={() => setActive(null)} className={cn("panel flex gap-3 p-3.5 transition-colors", active === idx && "border-primary/60")}>
            <span className="nums grid size-6 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-ink">{idx + 1}</span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">
                {r.title} <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal capitalize text-muted-foreground">{r.category}</span>
              </p>
              <p className="mt-1 max-w-[70ch] text-sm leading-relaxed text-foreground">{r.description}</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span>Likelihood: {LEVEL_LABEL[r.likelihood]}</span>
                <span>Impact: {LEVEL_LABEL[r.impact]}</span>
                <BasisTag basis={r.basis} reference={r.reference} />
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
