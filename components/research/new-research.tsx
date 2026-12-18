"use client";

import { cn } from "cn";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, CircleDashed, CircleSlash, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Notice, PageHeader, Spinner } from "@/components/app/bits";
import { CompanySearch } from "@/components/app/company-search";
import { Field, NativeSelect, Segmented, inputClass } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Depth } from "@/lib/ai/schemas";
import type { CompanyMatch } from "@/lib/data/types";
import { streamResearch } from "@/lib/research/client";
import { type ResearchReport, type StageState, STAGES } from "@/lib/research/types";
import { logActivity, saveResearch } from "@/lib/storage/db";
import { useServerStatus, useSettings, useStore } from "@/lib/storage/hooks";

const TIMEFRAMES = ["Long term (5+ years)", "Medium term (1 to 5 years)", "Short term (under 1 year)"];
const DEPTH_OPTIONS: { value: Depth; label: string; hint: string }[] = [
  { value: "quick", label: "Quick", hint: "3 fiscal years, key points" },
  { value: "standard", label: "Standard", hint: "5 fiscal years" },
  { value: "deep", label: "Deep", hint: "10 fiscal years, full detail" },
];

type Phase = "form" | "running" | "clarify" | "error";

function StageIcon({ status }: { status: StageState["status"] }) {
  if (status === "running") return <Spinner className="text-primary" />;
  if (status === "done") return <Check className="size-4 text-positive" />;
  if (status === "error") return <X className="size-4 text-destructive" />;
  if (status === "skipped") return <CircleSlash className="size-4 text-muted-foreground" />;
  return <CircleDashed className="size-4 text-muted-foreground/60" />;
}

export function StageList({ stages }: { stages: StageState[] }) {
  return (
    <ol className="space-y-1" aria-label="Research stages">
      {stages.map((s, i) => (
        <motion.li
          key={s.id}
          layout
          initial={false}
          animate={{ opacity: s.status === "pending" ? 0.55 : 1 }}
          className={cn("flex items-start gap-3 rounded-lg px-3 py-2.5", s.status === "running" && "bg-accent/60")}
        >
          <span className="nums mt-0.5 w-5 shrink-0 text-right text-xs text-muted-foreground">{i + 1}</span>
          <span className="mt-0.5 shrink-0">
            <StageIcon status={s.status} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">{s.label}</span>
            {s.detail && <span className={cn("block text-xs leading-relaxed", s.status === "error" ? "text-destructive" : "text-muted-foreground")}>{s.detail}</span>}
          </span>
          <span className="sr-only">{s.status}</span>
        </motion.li>
      ))}
    </ol>
  );
}

const initialStages = (): StageState[] => STAGES.map((s) => ({ id: s.id, label: s.label, status: "pending" }));

export function NewResearch() {
  const router = useRouter();
  const params = useSearchParams();
  const settings = useSettings();
  const { status } = useServerStatus();
  const datasets = useStore("datasets");

  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [picked, setPicked] = useState<CompanyMatch | null>(() => {
    const cik = params.get("cik");
    return cik ? { id: cik, cik, name: params.get("name") ?? "", ticker: params.get("ticker") ?? "" } : null;
  });
  const [companyName, setCompanyName] = useState("");
  const [ticker, setTicker] = useState("");
  const [exchange, setExchange] = useState("");
  const [timeframe, setTimeframe] = useState(TIMEFRAMES[0]);
  const [depth, setDepth] = useState<Depth | null>(null);
  const [competitors, setCompetitors] = useState("");
  const [price, setPrice] = useState("");
  const [priceDate, setPriceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [datasetId, setDatasetId] = useState(params.get("dataset") ?? "");

  const [phase, setPhase] = useState<Phase>("form");
  const [stages, setStages] = useState<StageState[]>(initialStages);
  const [error, setError] = useState<string | null>(null);
  const [clarify, setClarify] = useState<{ message: string; candidates: CompanyMatch[] } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const activeDepth = depth ?? settings.defaultDepth;
  const dataset = datasets.items.find((d) => d.id === datasetId);
  const aiOff = status && !status.gemini.configured;
  const noModel = status?.gemini.configured && !status.gemini.defaultModel && !settings.model;
  const canSubmit = Boolean(dataset || picked || companyName.trim() || ticker.trim() || (query.trim() && !aiOff));

  async function run(cik?: string) {
    const priceNum = Number(price);
    const currency = dataset?.currency ?? "USD";
    const body = {
      query: query.trim(),
      companyName: dataset ? dataset.name : picked ? picked.name : companyName.trim(),
      ticker: dataset ? (dataset.ticker ?? "") : picked ? picked.ticker : ticker.trim().toUpperCase(),
      exchange: exchange.trim(),
      timeframe,
      depth: activeDepth,
      cik: dataset ? undefined : (cik ?? picked?.cik),
      competitors: competitors
        .split(/[\s,;]+/)
        .map((t) => t.trim().toUpperCase())
        .filter((t) => /^[A-Z0-9.\-]{1,12}$/.test(t))
        .slice(0, 4),
      price: price && Number.isFinite(priceNum) && priceNum > 0 ? { price: priceNum, currency, asOf: priceDate, status: "manual" as const, sourceName: "Entered manually" } : null,
      manual: dataset,
      model: settings.model || undefined,
      useSearchGrounding: settings.useSearchGrounding,
    };
    setPhase("running");
    setError(null);
    setClarify(null);
    setStages(initialStages());
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    let report: ResearchReport | null = null;
    await streamResearch(
      body,
      (e) => {
        if (e.type === "stage") setStages((prev) => prev.map((s) => (s.id === e.stage.id ? e.stage : s)));
        else if (e.type === "clarify") {
          setClarify({ message: e.message, candidates: e.candidates });
          setPhase("clarify");
        } else if (e.type === "error") {
          setError(e.message);
          setPhase("error");
        } else report = e.report;
      },
      ctrl.signal,
    );
    if (ctrl.signal.aborted) return;
    const done = report as ResearchReport | null;
    if (!done) return;
    try {
      await saveResearch({ id: done.id, createdAt: done.createdAt, updatedAt: done.createdAt, report: done });
      await logActivity("research", `Researched ${done.company.name}`, `/research/${done.id}`);
    } catch {
      setError("The report was generated but could not be saved in this browser's storage. Private browsing modes can block local storage.");
      setPhase("error");
      return;
    }
    if (done.ai.status === "complete") toast.success(`Research report ready: ${done.company.name}`);
    else toast.warning(done.ai.status === "partial" ? "Report ready, with some AI sections missing" : "Data-only report ready: AI analysis was unavailable");
    router.push(`/research/${done.id}`);
  }

  function cancel() {
    abort.current?.abort();
    setPhase("form");
    toast.info("Research cancelled");
  }

  if (phase !== "form") {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader
          title={phase === "clarify" ? "Which company do you mean?" : phase === "error" ? "Research stopped" : "Researching"}
          description={phase === "running" ? "Company data is fetched from primary sources first; AI analysis runs on top of it. This usually takes one to three minutes." : undefined}
        />
        <div className="panel p-3 sm:p-4">
          <StageList stages={stages} />
        </div>
        <AnimatePresence>
          {phase === "clarify" && clarify && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="panel mt-4 p-4">
              <p className="text-sm leading-relaxed text-foreground">{clarify.message}</p>
              <ul className="mt-3 space-y-1.5">
                {clarify.candidates.map((c) => (
                  <li key={`${c.cik}-${c.ticker}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setPicked(c);
                        run(c.cik);
                      }}
                      className="flex w-full items-center gap-3 rounded-lg border border-input px-3 py-2.5 text-left text-sm transition-colors hover:border-primary hover:bg-accent"
                    >
                      <span className="nums w-16 shrink-0 font-medium text-ink">{c.ticker}</span>
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{c.exchange ?? "Unlisted"}</span>
                      <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
              <Button variant="ghost" className="mt-3" onClick={() => setPhase("form")}>
                None of these: edit the request
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
        {phase === "error" && error && (
          <Notice tone="error" title="No report was produced" className="mt-4">
            {error}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => setPhase("form")}>Edit the request</Button>
              <Link href="/analysis" className="inline-flex h-8 items-center rounded-lg border border-input px-2.5 text-sm font-medium hover:bg-muted">
                Enter data manually
              </Link>
            </div>
          </Notice>
        )}
        {phase === "running" && (
          <div className="mt-4 flex justify-end">
            <Button variant="outline" onClick={cancel}>
              Cancel research
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New research" description="Name a company and describe what you want to understand. Financial figures come from SEC filings or your own data; Gemini writes the analysis on top of them." />

      {aiOff && (
        <Notice tone="warn" title="Gemini is not configured" className="mb-5">
          The server has no GEMINI_API_KEY, so the report will contain sourced financial data, ratios and charts but no AI analysis. See <Link href="/settings" className="underline underline-offset-2">Settings</Link> for setup steps.
        </Notice>
      )}
      {noModel && (
        <Notice tone="warn" title="No Gemini model selected" className="mb-5">
          Choose a model in <Link href="/settings" className="underline underline-offset-2">Settings</Link> or set GEMINI_MODEL on the server. Without one, AI analysis is skipped.
        </Notice>
      )}

      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) run();
        }}
      >
        <section className="panel space-y-5 p-5">
          <Field label="What do you want to research?" hint={aiOff ? "Free text needs Gemini. Pick the company below instead." : "Plain language works. The first stage extracts the company, objective and time horizon."}>
            {(id) => <Textarea id={id} value={query} onChange={(e) => setQuery(e.target.value)} rows={3} maxLength={600} placeholder="Analyze NVIDIA for a long-term fundamental research perspective." className="bg-card dark:bg-input/30" />}
          </Field>

          {datasets.items.length > 0 && (
            <Field label="Data source">
              {(id) => (
                <NativeSelect id={id} value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
                  <option value="">SEC EDGAR filings (US-registered companies)</option>
                  {datasets.items.map((d) => (
                    <option key={d.id} value={d.id}>
                      Manual dataset: {d.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          )}

          {dataset ? (
            <Notice>
              Research will use the {dataset.years.length} fiscal year{dataset.years.length === 1 ? "" : "s"} you entered for <span className="font-medium text-foreground">{dataset.name}</span>. Every figure will be labelled as entered manually.
            </Notice>
          ) : picked ? (
            <div className="flex items-center gap-3 rounded-lg border border-primary/40 bg-accent/60 px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">
                  {picked.name || `CIK ${picked.cik}`} {picked.ticker && <span className="nums ml-1 text-muted-foreground">{picked.ticker}</span>}
                </p>
                <p className="text-xs text-muted-foreground">Confirmed in the SEC EDGAR registry (CIK {picked.cik.replace(/^0+/, "")})</p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(null)}>
                Change
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <Field label="Find the company" hint="Selecting from the registry confirms the exact legal entity.">
                {() => <CompanySearch onSelect={setPicked} ariaLabel="Find the company" />}
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="Company name" optional>
                  {(id) => <Input id={id} value={companyName} onChange={(e) => setCompanyName(e.target.value)} maxLength={160} placeholder="NVIDIA" className={inputClass} />}
                </Field>
                <Field label="Stock ticker" optional>
                  {(id) => <Input id={id} value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} maxLength={12} placeholder="NVDA" className={cn(inputClass, "nums uppercase")} />}
                </Field>
                <Field label="Exchange or country" optional>
                  {(id) => <Input id={id} value={exchange} onChange={(e) => setExchange(e.target.value)} maxLength={80} placeholder="Nasdaq, United States" className={inputClass} />}
                </Field>
              </div>
            </div>
          )}
        </section>

        <section className="panel space-y-5 p-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-[1fr_2fr]">
            <Field label="Research timeframe">
              {(id) => (
                <NativeSelect id={id} value={timeframe} onChange={(e) => setTimeframe(e.target.value)}>
                  {TIMEFRAMES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Research depth</span>
              <Segmented label="Research depth" value={activeDepth} onChange={setDepth} options={DEPTH_OPTIONS} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Competitor tickers" optional hint="Up to four US tickers. Gemini also suggests peers." className="sm:col-span-1">
              {(id) => <Input id={id} value={competitors} onChange={(e) => setCompetitors(e.target.value.toUpperCase())} placeholder="AMD, INTC" className={cn(inputClass, "nums")} />}
            </Field>
            <Field label={`Share price (${dataset?.currency ?? "USD"})`} optional hint={status?.quotes.configured ? "Leave empty to use the connected delayed quote." : "No price feed is connected. Enter one to calculate market multiples."}>
              {(id) => <Input id={id} type="number" inputMode="decimal" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Not provided" className={cn(inputClass, "nums")} />}
            </Field>
            <Field label="Price date" optional>
              {(id) => <Input id={id} type="date" value={priceDate} onChange={(e) => setPriceDate(e.target.value)} disabled={!price} className={cn(inputClass, "nums")} />}
            </Field>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-md text-xs leading-relaxed text-muted-foreground">Research output is educational, not financial advice. Nothing here is a recommendation to buy or sell.</p>
          <Button type="submit" size="lg" disabled={!canSubmit} className="h-10 px-4">
            <Sparkles /> Start research
          </Button>
        </div>
      </form>
    </div>
  );
}
