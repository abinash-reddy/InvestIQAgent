"use client";

import { ExternalLink, RefreshCw, Sparkles, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, Notice, PageHeader, Shimmer, Spinner } from "@/components/app/bits";
import { CompanySearch } from "@/components/app/company-search";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { CompanyFinancials, CompanyMatch, PriceInput } from "@/lib/data/types";
import { formatDate, formatPercent, formatPoint, timeAgo } from "@/lib/format";
import { type WatchItem, getOne, logActivity, put, remove } from "@/lib/storage/db";
import { useServerStatus, useStore } from "@/lib/storage/hooks";

async function fetchSnapshot(cik: string, ticker?: string): Promise<NonNullable<WatchItem["snapshot"]>> {
  const retrievedAt = new Date().toISOString();
  try {
    const res = await fetch(`/api/company/${cik}?years=2${ticker ? `&ticker=${encodeURIComponent(ticker)}` : ""}`);
    const json = await res.json();
    if (!res.ok) return { retrievedAt, error: json.error?.message ?? "Data unavailable." };
    const fin = json as CompanyFinancials;
    const latest = fin.periods.at(-1);
    const filing = fin.filings[0];
    return {
      retrievedAt: fin.retrievedAt,
      periodLabel: latest?.label,
      periodEnd: latest?.periodEnd,
      revenue: latest?.metrics.revenue,
      netIncome: latest?.metrics.netIncome,
      revenueGrowth: latest?.ratios.revenueGrowth,
      latestFiling: filing && { form: filing.form, filed: filing.filed, url: filing.url },
      error: latest ? undefined : "No structured annual data on SEC EDGAR.",
    };
  } catch {
    return { retrievedAt, error: "The data source could not be reached." };
  }
}

function Row({ item, quotes }: { item: WatchItem; quotes: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [editing, setEditing] = useState(false);
  const [quote, setQuote] = useState<{ price: PriceInput | null; message: string } | null>(null);
  const snap = item.snapshot;

  const refresh = async () => {
    if (!item.cik) return;
    setBusy(true);
    const snapshot = await fetchSnapshot(item.cik, item.ticker);
    const fresh = (await getOne("watchlist", item.id)) ?? item;
    await put("watchlist", { ...fresh, snapshot });
    if (quotes && item.ticker) {
      try {
        setQuote(await (await fetch(`/api/quote?ticker=${encodeURIComponent(item.ticker)}`)).json());
      } catch {}
    }
    setBusy(false);
    if (snapshot.error) toast.error(`${item.name}: ${snapshot.error}`);
    else toast.success(`${item.name} refreshed from SEC EDGAR`);
  };

  const researchHref = item.cik ? `/research/new?cik=${item.cik}&ticker=${encodeURIComponent(item.ticker ?? "")}&name=${encodeURIComponent(item.name)}` : "/research/new";

  return (
    <li className="panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-ink">
            <span className="nums mr-2">{item.ticker}</span>
            <span className="font-normal text-foreground">{item.name}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {item.exchange ? `${item.exchange}. ` : ""}Added {formatDate(item.addedAt)}. {item.lastResearchedAt ? `Last researched ${formatDate(item.lastResearchedAt)} (${timeAgo(item.lastResearchedAt)})` : "Not researched yet"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {item.lastResearchId && (
            <Link href={`/research/${item.lastResearchId}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Open last report
            </Link>
          )}
          <Link href={researchHref} className={buttonVariants({ size: "sm" })}>
            <Sparkles /> Research
          </Link>
          <Button variant="ghost" size="icon-sm" onClick={refresh} disabled={busy || !item.cik} aria-label={`Refresh data for ${item.name}`}>
            {busy ? <Spinner /> : <RefreshCw />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${item.name} from the watchlist`}
            className="text-muted-foreground hover:text-destructive"
            onClick={async () => {
              await remove("watchlist", item.id);
              toast.success(`Removed ${item.name} from the watchlist`);
            }}
          >
            <Trash2 />
          </Button>
        </div>
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-hairline pt-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
        {!snap ? (
          <div className="sm:col-span-2 lg:col-span-4"><Shimmer className="h-9" /></div>
        ) : snap.error ? (
          <p className="text-muted-foreground sm:col-span-2 lg:col-span-4">Data unavailable: {snap.error}</p>
        ) : (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Revenue {snap.periodLabel}</dt>
              <dd className="nums text-foreground">{formatPoint(snap.revenue, "money")}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Revenue growth</dt>
              <dd className="nums text-foreground">{snap.revenueGrowth?.value != null ? formatPercent(snap.revenueGrowth.value) : "Data unavailable"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Net income {snap.periodLabel}</dt>
              <dd className="nums text-foreground">{formatPoint(snap.netIncome, "money")}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Latest filing</dt>
              <dd>
                {snap.latestFiling ? (
                  <a href={snap.latestFiling.url} target="_blank" rel="noreferrer" className="nums inline-flex items-center gap-1 text-foreground underline decoration-border underline-offset-2">
                    {snap.latestFiling.form}, {formatDate(snap.latestFiling.filed)} <ExternalLink className="size-3" />
                  </a>
                ) : (
                  <span className="text-muted-foreground">Data unavailable</span>
                )}
              </dd>
            </div>
          </>
        )}
        <div>
          <dt className="text-xs text-muted-foreground">Share price</dt>
          <dd className="nums">
            {quote?.price ? (
              <span className="text-foreground">{quote.price.currency} {quote.price.price} <span className="text-xs text-muted-foreground">delayed, {quote.price.asOf}</span></span>
            ) : (
              <span className="text-muted-foreground">{quotes ? (quote?.message ?? "Refresh to load a delayed quote") : "Unavailable: no price feed"}</span>
            )}
          </dd>
        </div>
      </dl>
      {snap && !snap.error && <p className="mt-2 text-[11px] text-muted-foreground">Fiscal year ended {formatDate(snap.periodEnd)}. Source: SEC EDGAR annual filings, retrieved {formatDate(snap.retrievedAt)}. Historical, not real time.</p>}

      <div className="mt-3 border-t border-hairline pt-3">
        {editing ? (
          <div>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={4000} aria-label={`Research notes for ${item.name}`} placeholder="Why you are watching this company, what to check next" className="bg-card dark:bg-input/30" />
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setNotes(item.notes ?? ""); setEditing(false); }}>Cancel</Button>
              <Button
                size="sm"
                onClick={async () => {
                  const fresh = (await getOne("watchlist", item.id)) ?? item;
                  await put("watchlist", { ...fresh, notes });
                  setEditing(false);
                  toast.success("Notes saved");
                }}
              >
                Save notes
              </Button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="w-full rounded-md text-left text-sm leading-relaxed text-muted-foreground hover:text-foreground">
            {item.notes ? <span className="whitespace-pre-wrap text-foreground">{item.notes}</span> : "Add research notes"}
          </button>
        )}
      </div>
    </li>
  );
}

export function Watchlist() {
  const { items, loading } = useStore("watchlist");
  const { status } = useServerStatus();
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));

  const add = async (m: CompanyMatch) => {
    if (items.some((i) => i.id === m.cik)) return void toast.info(`${m.name} is already on the watchlist`);
    const item: WatchItem = { id: m.cik, cik: m.cik, name: m.name, ticker: m.ticker, exchange: m.exchange, addedAt: new Date().toISOString() };
    await put("watchlist", item);
    await logActivity("watchlist", `Added ${m.name} to the watchlist`, "/watchlist");
    toast.success(`Added ${m.name} to the watchlist`);
    const snapshot = await fetchSnapshot(m.cik, m.ticker);
    const fresh = await getOne("watchlist", item.id);
    if (fresh) await put("watchlist", { ...fresh, snapshot });
  };

  return (
    <div>
      <PageHeader title="Watchlist" description="Companies you are following, with their latest reported figures and your notes." />
      <div className="panel mb-5 p-4">
        <p className="mb-2 text-sm font-medium text-ink">Add a company</p>
        <CompanySearch onSelect={add} exclude={items.map((i) => i.cik ?? "")} ariaLabel="Add a company to the watchlist" />
      </div>
      <Notice className="mb-5">
        {status?.quotes.configured
          ? `Share prices come from ${status.quotes.provider}: end-of-day figures, not real time.`
          : "Share prices are not tracked: no market data feed is connected. The watchlist shows reported annual figures and filings from SEC EDGAR, which are historical."}
      </Notice>
      {loading ? (
        <div className="space-y-3">{[0, 1].map((i) => <Shimmer key={i} className="h-40" />)}</div>
      ) : sorted.length === 0 ? (
        <EmptyState icon={Star} title="Your watchlist is empty">Search for a company above to start following it. You can also add one from any research report.</EmptyState>
      ) : (
        <ul className="space-y-3">{sorted.map((i) => <Row key={i.id} item={i} quotes={Boolean(status?.quotes.configured)} />)}</ul>
      )}
    </div>
  );
}
