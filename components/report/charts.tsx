"use client";

import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CompanyFinancials, FiscalPeriod, MetricKey, RatioKey } from "@/lib/data/types";
import { METRIC_META } from "@/lib/data/types";
import { formatMoney, formatMultiple, formatPercent } from "@/lib/format";

/**
 * Report charts. One y-axis per chart, thin marks, recessive grid, a legend
 * whenever there is more than one series, and a hover tooltip on every mark.
 * The Key metrics table in the report is the accessible table view of the
 * same numbers.
 */

const AXIS = { fontSize: 12, fill: "var(--chart-axis)" } as const;
export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];

type Fmt = (v: number) => string;

interface TipRow {
  name?: string | number;
  value?: number | string | null;
  color?: string;
  payload?: Record<string, unknown>;
}

function Tip({ active, payload, label, fmt, footer }: { active?: boolean; payload?: readonly TipRow[]; label?: string | number; fmt: Fmt; footer?: (row: Record<string, unknown>) => string | null }) {
  if (!active || !payload?.length) return null;
  const extra = footer?.(payload[0].payload ?? {});
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg shadow-black/20">
      <p className="mb-1 font-medium text-foreground">{label}</p>
      {payload.map((p, i) => (
        <p key={i} className="nums flex items-center gap-2 text-muted-foreground">
          <span className="size-2 rounded-sm" style={{ background: p.color }} />
          <span>{p.name}</span>
          <span className="ml-auto pl-4 font-medium text-foreground">{typeof p.value === "number" ? fmt(p.value) : "Unavailable"}</span>
        </p>
      ))}
      {extra && <p className="mt-1 border-t border-border pt-1 text-muted-foreground">{extra}</p>}
    </div>
  );
}

function Frame({ title, subtitle, children, empty, height = 260 }: { title: string; subtitle: string; children: React.ReactElement; empty: boolean; height?: number }) {
  return (
    <figure className="panel p-4">
      <figcaption className="mb-3">
        <p className="text-sm font-medium text-ink">{title}</p>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </figcaption>
      {empty ? (
        <div className="grid place-items-center rounded-lg border border-dashed border-border text-sm text-muted-foreground" style={{ height }}>
          Data unavailable for this chart
        </div>
      ) : (
        <div style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

const legendText = (value: string) => <span className="text-xs text-muted-foreground">{value}</span>;
const provenance = (fin: CompanyFinancials) => (fin.identity.origin === "sec" ? "Source: SEC EDGAR annual filings" : "Source: manual entry");

function rows(periods: FiscalPeriod[], metrics: MetricKey[], ratios: RatioKey[] = []) {
  return periods.map((p) => {
    const row: Record<string, string | number | null> = { label: p.label };
    for (const k of metrics) row[k] = p.metrics[k].value;
    for (const k of ratios) row[k] = p.ratios[k].value;
    return row;
  });
}

export function RevenueChart({ fin }: { fin: CompanyFinancials }) {
  const data = rows(fin.periods, ["revenue"], ["revenueGrowth"]);
  const money: Fmt = (v) => formatMoney(v, fin.currency);
  const last = data.length - 1;
  return (
    <Frame title="Revenue" subtitle={`Fiscal years, ${fin.currency}. ${provenance(fin)}`} empty={!data.some((d) => d.revenue !== null)}>
      <BarChart data={data} margin={{ top: 20, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatMoney(v, fin.currency, 0)} width={62} />
        <Tooltip
          cursor={{ fill: "var(--chart-grid)" }}
          content={(p) => (
            <Tip
              {...(p as object)}
              fmt={money}
              footer={(r) => (typeof r.revenueGrowth === "number" ? `Growth on prior year: ${formatPercent(r.revenueGrowth)}` : null)}
            />
          )}
        />
        <Bar dataKey="revenue" name="Revenue" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false}>
          <LabelList dataKey="revenue" position="top" content={(p) => (p.index === last && typeof p.value === "number" ? <text x={Number(p.x) + Number(p.width) / 2} y={Number(p.y) - 6} textAnchor="middle" fontSize={12} fontWeight={500} fill="var(--foreground)">{money(p.value)}</text> : null)} />
        </Bar>
      </BarChart>
    </Frame>
  );
}

export function MarginChart({ fin }: { fin: CompanyFinancials }) {
  const data = rows(fin.periods, [], ["grossMargin", "operatingMargin", "netMargin"]);
  const series: { key: RatioKey; name: string }[] = [
    { key: "grossMargin", name: "Gross margin" },
    { key: "operatingMargin", name: "Operating margin" },
    { key: "netMargin", name: "Net margin" },
  ];
  const present = series.filter((s) => data.some((d) => d[s.key] !== null));
  return (
    <Frame title="Profitability" subtitle={`Margins as a share of revenue. Calculated from reported figures`} empty={!present.length}>
      <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} padding={{ left: 16, right: 16 }} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} width={44} />
        <Tooltip cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} content={(p) => <Tip {...(p as object)} fmt={(v) => formatPercent(v)} />} />
        <Legend verticalAlign="top" align="left" height={30} iconType="plainline" formatter={legendText} />
        {present.map((s) => (
          <Line
            key={s.key}
            type="linear"
            dataKey={s.key}
            name={s.name}
            stroke={SERIES[series.indexOf(s)]}
            strokeWidth={2}
            dot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)", fill: SERIES[series.indexOf(s)] }}
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </Frame>
  );
}

export function CashFlowChart({ fin }: { fin: CompanyFinancials }) {
  const data = rows(fin.periods, ["operatingCashFlow", "freeCashFlow"]);
  const money: Fmt = (v) => formatMoney(v, fin.currency);
  return (
    <Frame title="Cash generation" subtitle={`Operating and free cash flow, ${fin.currency}. Free cash flow = operating cash flow − capital expenditures`} empty={!data.some((d) => d.operatingCashFlow !== null || d.freeCashFlow !== null)}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="24%" barGap={2}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatMoney(v, fin.currency, 0)} width={62} />
        <Tooltip cursor={{ fill: "var(--chart-grid)" }} content={(p) => <Tip {...(p as object)} fmt={money} />} />
        <Legend verticalAlign="top" align="left" height={30} iconType="square" iconSize={9} formatter={legendText} />
        <Bar dataKey="operatingCashFlow" name="Operating cash flow" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />
        <Bar dataKey="freeCashFlow" name="Free cash flow" fill="var(--series-3)" radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />
      </BarChart>
    </Frame>
  );
}

/** One bar per company for a single metric. Colour follows the company, not its rank. */
export function CompanyBarChart({ title, subtitle, data, kind, currency }: { title: string; subtitle: string; data: { name: string; value: number | null; color: string; period?: string }[]; kind: "money" | "percent" | "multiple" | "perShare"; currency: string }) {
  const fmt: Fmt = (v) => (kind === "money" ? formatMoney(v, currency) : kind === "percent" ? formatPercent(v) : kind === "multiple" ? formatMultiple(v) : v.toFixed(2));
  const axisFmt = (v: number) => (kind === "money" ? formatMoney(v, currency, 0) : kind === "percent" ? `${Math.round(v * 100)}%` : kind === "multiple" ? `${v}×` : String(v));
  return (
    <Frame title={title} subtitle={subtitle} empty={!data.some((d) => d.value !== null)} height={220}>
      <BarChart data={data} margin={{ top: 18, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} interval={0} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={axisFmt} width={58} />
        <Tooltip cursor={{ fill: "var(--chart-grid)" }} content={(p) => <Tip {...(p as object)} fmt={fmt} footer={(r) => (r.period ? `Fiscal period: ${r.period}` : null)} />} />
        <Bar dataKey="value" name={title} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.name} fill={d.color} />
          ))}
          <LabelList dataKey="value" position="top" formatter={(v: unknown) => (typeof v === "number" ? fmt(v) : "")} style={{ fontSize: 11, fill: "var(--foreground)" }} />
        </Bar>
      </BarChart>
    </Frame>
  );
}

/** Indexed multi-year lines (first year = 100) so companies of different size share one axis. */
export function IndexedLineChart({ title, subtitle, series }: { title: string; subtitle: string; series: { name: string; color: string; points: { label: string; value: number | null }[] }[] }) {
  const labels = [...new Set(series.flatMap((s) => s.points.map((p) => p.label)))].sort();
  const data = labels.map((label) => {
    const row: Record<string, string | number | null> = { label };
    for (const s of series) {
      const base = s.points.find((p) => p.value !== null && p.value > 0)?.value ?? null;
      const v = s.points.find((p) => p.label === label)?.value ?? null;
      row[s.name] = base && v !== null ? (v / base) * 100 : null;
    }
    return row;
  });
  return (
    <Frame title={title} subtitle={subtitle} empty={!data.length} height={260}>
      <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} padding={{ left: 16, right: 16 }} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} />
        <Tooltip cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} content={(p) => <Tip {...(p as object)} fmt={(v) => v.toFixed(0)} />} />
        <Legend verticalAlign="top" align="left" height={30} iconType="plainline" formatter={legendText} />
        {series.map((s) => (
          <Line key={s.name} type="linear" dataKey={s.name} stroke={s.color} strokeWidth={2} dot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)", fill: s.color }} isAnimationActive={false} connectNulls />
        ))}
      </LineChart>
    </Frame>
  );
}

export const metricLabel = (k: string) => (METRIC_META as Record<string, { label: string }>)[k]?.label ?? k;
