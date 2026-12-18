"use client";

import { Plus, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Notice, PageHeader } from "@/components/app/bits";
import { Field, NativeSelect, inputClass } from "@/components/app/form";
import { FinancialTable } from "@/components/report/parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { buildFinancialsFromManual } from "@/lib/data/providers/manual";
import { type ManualDataset, type ManualYear, type MetricKey, METRIC_META } from "@/lib/data/types";
import { logActivity, put, remove } from "@/lib/storage/db";
import { useStore } from "@/lib/storage/hooks";
import { Documents } from "./documents";

const GROUPS: { title: string; keys: MetricKey[] }[] = [
  { title: "Income statement", keys: ["revenue", "costOfRevenue", "grossProfit", "operatingIncome", "pretaxIncome", "incomeTax", "netIncome", "epsDiluted"] },
  { title: "Balance sheet", keys: ["totalAssets", "currentAssets", "cash", "totalLiabilities", "currentLiabilities", "totalDebt", "equity"] },
  { title: "Cash flow", keys: ["operatingCashFlow", "capex", "depreciationAmortization"] },
];
const SCALES = [
  { value: 1, label: "Exact amounts" },
  { value: 1e3, label: "Thousands" },
  { value: 1e6, label: "Millions" },
  { value: 1e9, label: "Billions" },
];

const blank = (): ManualDataset => {
  const y = new Date().getFullYear() - 1;
  return {
    id: `manual-${crypto.randomUUID()}`,
    name: "",
    ticker: "",
    industry: "",
    currency: "USD",
    scale: 1e6,
    sharesOutstanding: null,
    sourceNote: "",
    updatedAt: new Date().toISOString(),
    years: [y - 1, y].map((fy) => ({ fiscalYear: fy, periodEnd: `${fy}-12-31`, values: {} })),
  };
};

function ManualEditor() {
  const { items } = useStore("datasets");
  const [ds, setDs] = useState<ManualDataset>(blank);
  const [dirty, setDirty] = useState(false);
  const saved = items.some((d) => d.id === ds.id);
  const edit = (patch: Partial<ManualDataset>) => {
    setDs((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  const setYear = (i: number, patch: Partial<ManualYear>) => edit({ years: ds.years.map((y, j) => (j === i ? { ...y, ...patch } : y)) });
  const setValue = (i: number, key: MetricKey, raw: string) => {
    const n = raw.trim() === "" ? null : Number(raw);
    setYear(i, { values: { ...ds.years[i].values, [key]: n === null || Number.isFinite(n) ? n : null } });
  };

  const preview = useMemo(() => buildFinancialsFromManual({ ...ds, name: ds.name || "Untitled company" }), [ds]);
  const hasNumbers = ds.years.some((y) => Object.values(y.values).some((v) => v !== null && v !== undefined));
  const valid = ds.name.trim().length > 0 && /^[A-Z]{3}$/.test(ds.currency) && ds.years.every((y) => /^\d{4}-\d{2}-\d{2}$/.test(y.periodEnd)) && hasNumbers;

  const save = async () => {
    const next = { ...ds, name: ds.name.trim(), updatedAt: new Date().toISOString() };
    await put("datasets", next);
    await logActivity("dataset", `Saved manual dataset for ${next.name}`, "/analysis");
    setDs(next);
    setDirty(false);
    toast.success("Dataset saved");
  };

  return (
    <div className="space-y-5">
      <Notice>
        Use this for companies that do not file with the US SEC, or to analyse figures from a report you hold. Values you type are labelled "Entered manually" everywhere and are never mixed with filing-sourced data.
      </Notice>

      {items.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Saved datasets" className="min-w-64">
            {(id) => (
              <NativeSelect
                id={id}
                value={saved ? ds.id : ""}
                onChange={(e) => {
                  const found = items.find((d) => d.id === e.target.value);
                  setDs(found ?? blank());
                  setDirty(false);
                }}
              >
                <option value="">New dataset</option>
                {items.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </NativeSelect>
            )}
          </Field>
          {saved && (
            <Button
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              onClick={async () => {
                await remove("datasets", ds.id);
                setDs(blank());
                setDirty(false);
                toast.success("Dataset deleted");
              }}
            >
              <Trash2 /> Delete dataset
            </Button>
          )}
        </div>
      )}

      <section className="panel grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Company name" className="lg:col-span-2">
          {(id) => <Input id={id} value={ds.name} maxLength={160} onChange={(e) => edit({ name: e.target.value })} placeholder="Company as named in the report" className={inputClass} />}
        </Field>
        <Field label="Ticker" optional>
          {(id) => <Input id={id} value={ds.ticker ?? ""} maxLength={12} onChange={(e) => edit({ ticker: e.target.value.toUpperCase() })} className={`${inputClass} nums`} />}
        </Field>
        <Field label="Industry" optional>
          {(id) => <Input id={id} value={ds.industry ?? ""} maxLength={160} onChange={(e) => edit({ industry: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="Currency code">
          {(id) => <Input id={id} value={ds.currency} maxLength={3} onChange={(e) => edit({ currency: e.target.value.toUpperCase() })} placeholder="USD" className={`${inputClass} nums`} />}
        </Field>
        <Field label="Amounts are entered in">
          {(id) => (
            <NativeSelect id={id} value={ds.scale} onChange={(e) => edit({ scale: Number(e.target.value) })}>
              {SCALES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </NativeSelect>
          )}
        </Field>
        <Field label="Shares outstanding" optional hint="Actual share count, not scaled.">
          {(id) => <Input id={id} type="number" min="0" step="any" value={ds.sharesOutstanding ?? ""} onChange={(e) => edit({ sharesOutstanding: e.target.value === "" ? null : Number(e.target.value) })} className={`${inputClass} nums`} />}
        </Field>
        <Field label="Where the figures come from" optional>
          {(id) => <Input id={id} value={ds.sourceNote ?? ""} maxLength={400} onChange={(e) => edit({ sourceNote: e.target.value })} placeholder="Annual report 2025, page 88" className={inputClass} />}
        </Field>
      </section>

      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-3">
          <div>
            <h2 className="text-[15px] font-medium text-ink">Financial figures</h2>
            <p className="text-xs text-muted-foreground">Leave a cell empty when the figure is not available. EPS is per share and is not scaled.</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={ds.years.length >= 10}
            onClick={() => {
              const last = ds.years.at(-1);
              const fy = (last?.fiscalYear ?? new Date().getFullYear() - 1) + 1;
              edit({ years: [...ds.years, { fiscalYear: fy, periodEnd: `${fy}${last ? last.periodEnd.slice(4) : "-12-31"}`, values: {} }] });
            }}
          >
            <Plus /> Add fiscal year
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-max border-collapse text-sm">
            <thead>
              <tr className="bg-muted/50 text-xs text-muted-foreground">
                <th scope="col" className="sticky left-0 z-10 bg-muted py-2 pl-5 pr-3 text-left font-medium">Fiscal year</th>
                {ds.years.map((y, i) => (
                  <th key={i} scope="col" className="px-2 py-2 text-left font-medium">
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        aria-label={`Fiscal year ${i + 1}`}
                        value={y.fiscalYear}
                        onChange={(e) => {
                          const fy = Number(e.target.value);
                          setYear(i, { fiscalYear: fy, periodEnd: fy > 1900 && fy < 2200 ? `${fy}${y.periodEnd.slice(4)}` : y.periodEnd });
                        }}
                        className={`${inputClass} nums h-8 w-20`}
                      />
                      {ds.years.length > 1 && (
                        <button type="button" aria-label={`Remove fiscal year ${y.fiscalYear}`} onClick={() => edit({ years: ds.years.filter((_, j) => j !== i) })} className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-destructive">
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
              <tr className="text-xs text-muted-foreground">
                <th scope="row" className="sticky left-0 z-10 bg-card py-2 pl-5 pr-3 text-left font-normal">Period end date</th>
                {ds.years.map((y, i) => (
                  <td key={i} className="px-2 py-1.5">
                    <Input type="date" aria-label={`Period end for fiscal year ${y.fiscalYear}`} value={y.periodEnd} onChange={(e) => setYear(i, { periodEnd: e.target.value })} className={`${inputClass} nums h-8 w-36`} />
                  </td>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUPS.map((g) => (
                <FragmentRows key={g.title} title={g.title} span={ds.years.length + 1}>
                  {g.keys.map((k) => (
                    <tr key={k} className="border-t border-hairline">
                      <th scope="row" className="sticky left-0 z-10 bg-card py-1.5 pl-5 pr-3 text-left font-normal">{METRIC_META[k].label}</th>
                      {ds.years.map((y, i) => (
                        <td key={i} className="px-2 py-1.5">
                          <Input type="number" step="any" inputMode="decimal" aria-label={`${METRIC_META[k].label}, fiscal year ${y.fiscalYear}`} value={y.values[k] ?? ""} onChange={(e) => setValue(i, k, e.target.value)} className={`${inputClass} nums h-8 w-32 text-right`} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </FragmentRows>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {hasNumbers && (
        <section>
          <h2 className="mb-1 font-display text-xl text-ink">Calculated ratios</h2>
          <p className="mb-3 text-sm text-muted-foreground">Calculated live from your entries with the same formulas used for filing data. A ratio stays unavailable until all of its inputs are entered.</p>
          <FinancialTable fin={preview} caption="Ratios from manual entries" ratios={["revenueGrowth", "grossMargin", "operatingMargin", "netMargin", "epsGrowth", "fcfMargin", "debtToEquity", "currentRatio", "roe", "roic"]} />
        </section>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {!valid && <p className="mr-auto text-xs text-muted-foreground">Enter a company name, a three-letter currency code and at least one figure to save.</p>}
        <Button variant="outline" disabled={!valid || !dirty} onClick={save}>
          {saved && !dirty ? "Saved" : "Save dataset"}
        </Button>
        {saved && !dirty ? (
          <Link href={`/research/new?dataset=${encodeURIComponent(ds.id)}`} className={buttonVariants()}>
            <Sparkles /> Research this dataset
          </Link>
        ) : (
          <Button disabled>
            <Sparkles /> Research this dataset
          </Button>
        )}
      </div>
    </div>
  );
}

function FragmentRows({ title, span, children }: { title: string; span: number; children: React.ReactNode }) {
  return (
    <>
      <tr className="border-t border-hairline bg-muted/30">
        <th scope="colgroup" colSpan={span} className="py-1.5 pl-5 text-left text-xs font-medium text-muted-foreground">{title}</th>
      </tr>
      {children}
    </>
  );
}

export function Analysis() {
  return (
    <div>
      <PageHeader title="Financial analysis" description="Question your own documents and analyse figures you enter yourself. Both stay in this browser." />
      <Tabs defaultValue="documents">
        <TabsList className="mb-5">
          <TabsTrigger value="documents" className="px-3">Document analysis</TabsTrigger>
          <TabsTrigger value="manual" className="px-3">Manual financial data</TabsTrigger>
        </TabsList>
        <TabsContent value="documents">
          <Documents />
        </TabsContent>
        <TabsContent value="manual">
          <ManualEditor />
        </TabsContent>
      </Tabs>
    </div>
  );
}
