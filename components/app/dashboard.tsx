"use client";

import { cn } from "cn";
import { Activity, ArrowRight, FileText, FolderOpen, Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EmptyState, Notice, PageHeader, Shimmer } from "@/components/app/bits";
import { CompanySearch } from "@/components/app/company-search";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPoint, timeAgo } from "@/lib/format";
import type { SavedResearch } from "@/lib/research/types";
import { useServerStatus, useSettings, useStore } from "@/lib/storage/hooks";

function Card({ title, href, linkLabel, children, className }: { title: string; href?: string; linkLabel?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("panel flex min-w-0 flex-col p-5", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-medium text-ink">{title}</h2>
        {href && (
          <Link href={href} className="inline-flex items-center gap-1 rounded text-xs text-muted-foreground hover:text-foreground">
            {linkLabel} <ArrowRight className="size-3" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export function AiStatusBadge({ r }: { r: SavedResearch }) {
  const s = r.report.ai.status;
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", s === "complete" ? "bg-positive/12 text-positive" : "bg-caution/12 text-caution")}>
      {s === "complete" ? "AI complete" : s === "partial" ? "AI partial" : "Data only"}
    </span>
  );
}

export function Dashboard() {
  const router = useRouter();
  const settings = useSettings();
  const { status } = useServerStatus();
  const research = useStore("research");
  const watchlist = useStore("watchlist");
  const activity = useStore("activity");
  const [quick, setQuick] = useState("");

  const recent = [...research.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const complete = recent.filter((r) => r.report.ai.status !== "unavailable");
  const feed = [...activity.items].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 7);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div>
      <PageHeader
        title={`${greeting}. ${settings.workspaceName}`}
        description="Your research workspace. Everything here is stored in this browser only."
        actions={
          <Link href="/research/new" className={cn(buttonVariants({ size: "lg" }), "h-9 px-3.5")}>
            <Sparkles /> New research
          </Link>
        }
      />

      {status && !status.gemini.configured && (
        <Notice tone="warn" title="Gemini is not configured" className="mb-5">
          AI analysis is switched off until a GEMINI_API_KEY is added on the server. Company search, SEC financial data, ratios, charts, comparison and exports all work without it. <Link href="/settings" className="underline underline-offset-2">Setup steps</Link>
        </Notice>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card title="Start new research" className="xl:col-span-2">
          <p className="mb-3 text-sm text-muted-foreground">Pick a company from the SEC registry, or describe what you want to research.</p>
          <CompanySearch onSelect={(m) => router.push(`/research/new?cik=${m.cik}&ticker=${encodeURIComponent(m.ticker)}&name=${encodeURIComponent(m.name)}`)} inputClassName="h-11 text-[15px]" placeholder="Company name or ticker, for example NVIDIA or NVDA" />
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              router.push(quick.trim() ? `/research/new?q=${encodeURIComponent(quick.trim())}` : "/research/new");
            }}
          >
            <Input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="Or describe it: Analyze Microsoft's cash flow quality" aria-label="Describe your research" className="h-10 bg-card dark:bg-input/30" />
            <Button type="submit" variant="outline" className="h-10 px-3.5">
              Continue
            </Button>
          </form>
        </Card>

        <Card title="Market overview">
          <div className="flex flex-1 flex-col justify-center rounded-lg border border-dashed border-border p-4 text-sm leading-relaxed text-muted-foreground">
            <p className="font-medium text-foreground">Data unavailable</p>
            <p className="mt-1">No verified market data feed is connected, so index levels and prices are not shown. {status?.quotes.configured ? `Delayed quotes are available per company through ${status.quotes.provider}.` : "Company financials come from SEC filings instead."}</p>
          </div>
        </Card>

        <Card title="Recently researched" href="/research" linkLabel="All research" className="xl:col-span-2">
          {research.loading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Shimmer key={i} className="h-14" />)}</div>
          ) : recent.length === 0 ? (
            <EmptyState icon={FolderOpen} title="No research yet" action={<Link href="/research/new" className={buttonVariants({ variant: "outline" })}>Research your first company</Link>}>
              Reports you generate are saved here automatically.
            </EmptyState>
          ) : (
            <ul className="-mx-2 divide-y divide-hairline">
              {recent.slice(0, 5).map((r) => {
                const latest = r.report.financials.periods.at(-1);
                return (
                  <li key={r.id}>
                    <Link href={`/research/${r.id}`} className="flex items-center gap-4 rounded-lg px-2 py-3 transition-colors hover:bg-muted/60">
                      <span className="nums grid h-9 w-14 shrink-0 place-items-center rounded-md bg-muted text-xs font-semibold text-ink">{r.report.company.ticker ?? "N/A"}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">{r.report.company.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{r.report.company.industry ?? "Industry unavailable"}</span>
                      </span>
                      <span className="nums hidden text-right text-xs text-muted-foreground sm:block">
                        <span className="block text-sm text-foreground">{latest ? formatPoint(latest.metrics.revenue, "money") : "Data unavailable"}</span>
                        {latest ? `Revenue ${latest.label}` : "No financials"}
                      </span>
                      <AiStatusBadge r={r} />
                      <span className="hidden w-16 shrink-0 text-right text-xs text-muted-foreground md:block">{timeAgo(r.createdAt)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Watchlist" href="/watchlist" linkLabel="Open watchlist">
          {watchlist.loading ? (
            <Shimmer className="h-24" />
          ) : watchlist.items.length === 0 ? (
            <EmptyState icon={Star} title="Nothing on the watchlist" action={<Link href="/watchlist" className={buttonVariants({ variant: "outline" })}>Add companies</Link>}>
              Track companies and when you last researched them.
            </EmptyState>
          ) : (
            <ul className="-mx-2 divide-y divide-hairline">
              {watchlist.items.slice(0, 6).map((w) => (
                <li key={w.id}>
                  <Link href="/watchlist" className="flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/60">
                    <span className="min-w-0">
                      <span className="nums mr-2 text-sm font-medium text-ink">{w.ticker ?? ""}</span>
                      <span className="truncate text-sm text-muted-foreground">{w.name}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{w.lastResearchedAt ? `Researched ${timeAgo(w.lastResearchedAt)}` : "Not researched"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Saved reports" href="/reports" linkLabel="All reports" className="xl:col-span-2">
          {complete.length === 0 ? (
            <p className="text-sm text-muted-foreground">Completed reports can be exported as PDF, CSV or JSON from the Reports page.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {complete.slice(0, 4).map((r) => (
                <li key={r.id}>
                  <Link href={`/research/${r.id}`} className="flex items-start gap-3 rounded-lg border border-hairline p-3 transition-colors hover:border-primary/60">
                    <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{r.report.company.name}</span>
                      <span className="block text-xs capitalize text-muted-foreground">{r.report.request.depth} report, {timeAgo(r.createdAt)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Research activity">
          {feed.length === 0 ? (
            <p className="text-sm text-muted-foreground">Your research, exports and watchlist changes will be listed here.</p>
          ) : (
            <ol className="space-y-3">
              {feed.map((a) => (
                <li key={a.id} className="flex gap-3 text-sm">
                  <Activity className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    {a.href ? <Link href={a.href} className="text-foreground hover:underline">{a.text}</Link> : <span className="text-foreground">{a.text}</span>}
                    <span className="block text-xs text-muted-foreground">{timeAgo(a.at)}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
