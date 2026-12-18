"use client";

import { cn } from "cn";
import { useInView } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Shimmer } from "@/components/app/bits";
import { CompanyBarChart, MarginChart, RevenueChart, SERIES } from "@/components/report/charts";
import { PeerTable } from "@/components/report/parts";
import type { CompanyFinancials } from "@/lib/data/types";
import { formatDate } from "@/lib/format";
import { toPeerRow } from "@/lib/research/peers";

/**
 * Landing page previews that render the real report components with real
 * data fetched from SEC EDGAR when the section scrolls into view. If the
 * source is unreachable the preview says so; no figures are made up.
 */

const TICKERS = [
  { ticker: "NVDA", cik: "1045810" },
  { ticker: "MSFT", cik: "789019" },
  { ticker: "AAPL", cik: "320193" },
];

function Unavailable({ what }: { what: string }) {
  return (
    <div className="grid min-h-56 place-items-center rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
      <p>
        <span className="block font-medium text-foreground">Live preview unavailable</span>
        {what} could not be loaded from SEC EDGAR right now. Nothing is shown in its place.
      </p>
    </div>
  );
}

export function LiveFinancials() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "200px" });
  const [active, setActive] = useState(TICKERS[0]);
  const [result, setResult] = useState<{ ticker: string; fin?: CompanyFinancials; error?: boolean } | null>(null);
  // Loading is derived: the last result belongs to a different ticker (or none has arrived yet).
  const state = result?.ticker === active.ticker ? { fin: result.fin, error: result.error, loading: false } : { loading: true };

  useEffect(() => {
    if (!inView) return;
    let live = true;
    fetch(`/api/company/${active.cik}?years=5&ticker=${active.ticker}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.periods?.length) throw new Error();
        if (live) setResult({ ticker: active.ticker, fin: j });
      })
      .catch(() => live && setResult({ ticker: active.ticker, error: true }));
    return () => {
      live = false;
    };
  }, [inView, active]);

  return (
    <div ref={ref}>
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Choose a company for the live preview">
        {TICKERS.map((t) => (
          <button
            key={t.ticker}
            type="button"
            aria-pressed={t.ticker === active.ticker}
            onClick={() => setActive(t)}
            className={cn("nums rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors", t.ticker === active.ticker ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground hover:text-foreground")}
          >
            {t.ticker}
          </button>
        ))}
        {state.fin && !state.loading && (
          <p className="ml-1 text-xs text-muted-foreground">
            {state.fin.identity.name}. Live from SEC EDGAR, retrieved {formatDate(state.fin.retrievedAt)}
          </p>
        )}
      </div>
      {state.error ? (
        <Unavailable what="Financial statements" />
      ) : state.loading || !state.fin ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading live financial data">
          <Shimmer className="h-[332px]" />
          <Shimmer className="h-[332px]" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <RevenueChart fin={state.fin} />
          <MarginChart fin={state.fin} />
        </div>
      )}
    </div>
  );
}

const PEERS = [
  { cik: "1045810", ticker: "NVDA" },
  { cik: "2488", ticker: "AMD" },
  { cik: "50863", ticker: "INTC" },
];

export function LiveComparison() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "200px" });
  const [state, setState] = useState<{ companies?: CompanyFinancials[]; warnings?: string[]; error?: boolean }>({});

  useEffect(() => {
    if (!inView) return;
    let live = true;
    fetch("/api/compare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companies: PEERS, years: 2 }) })
      .then(async (r) => {
        const j = await r.json();
        const companies = (j.companies as CompanyFinancials[] | undefined)?.filter((c) => c.periods.length) ?? [];
        if (!r.ok || companies.length < 2) throw new Error();
        if (live) setState({ companies, warnings: j.warnings });
      })
      .catch(() => live && setState({ error: true }));
    return () => {
      live = false;
    };
  }, [inView]);

  const companies = state.companies;
  return (
    <div ref={ref}>
      {state.error ? (
        <Unavailable what="The peer comparison" />
      ) : !companies ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading live comparison">
          <Shimmer className="h-72" />
          <Shimmer className="h-72" />
        </div>
      ) : (
        <div className="space-y-4">
          {state.warnings?.map((w, i) => (
            <p key={i} className="rounded-lg border border-caution/30 bg-caution/8 px-3.5 py-2.5 text-sm leading-relaxed">
              <span className="font-medium">Compare with care.</span> {w}
            </p>
          ))}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {(["operatingMargin", "revenueGrowth"] as const).map((key) => (
              <CompanyBarChart
                key={key}
                title={key === "operatingMargin" ? "Operating margin" : "Revenue growth"}
                subtitle="Latest fiscal year for each company. Source: SEC EDGAR"
                kind="percent"
                currency="USD"
                data={companies.map((c, i) => {
                  const p = c.periods.at(-1)!;
                  return { name: c.identity.ticker ?? c.identity.name, value: p.ratios[key].value, color: SERIES[i], period: `${p.label}, ended ${p.periodEnd}` };
                })}
              />
            ))}
          </div>
          <PeerTable peers={companies.map((c) => toPeerRow(c, "user"))} showOrigin={false} />
        </div>
      )}
    </div>
  );
}
