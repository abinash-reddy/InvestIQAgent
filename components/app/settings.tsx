"use client";

import { cn } from "cn";
import { CheckCircle2, CircleAlert, Download, Trash2 } from "lucide-react";
import { useTheme } from "next-themes";
import { useState } from "react";
import { toast } from "sonner";
import { Disclaimer, PageHeader, Shimmer } from "@/components/app/bits";
import { Field, NativeSelect, Segmented, inputClass } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { download } from "@/lib/export";
import { clearAll, exportWorkspace } from "@/lib/storage/db";
import { saveSettings, useMounted, useServerStatus, useSettings, useStore } from "@/lib/storage/hooks";

function StatusRow({ ok, title, children }: { ok: boolean; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-3">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-positive" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-caution" />}
      <div className="min-w-0 text-sm">
        <p className="font-medium text-ink">{title}</p>
        <div className="leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

function Panel({ id, title, description, children }: { id?: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="panel scroll-mt-20 p-5">
      <h2 className="text-[15px] font-medium text-ink">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-muted px-1.5 py-0.5 text-[12px] text-foreground">{children}</code>;

export function SettingsPage() {
  const settings = useSettings();
  const { status, error, reload } = useServerStatus(true);
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const [name, setName] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const research = useStore("research");
  const watchlist = useStore("watchlist");
  const documents = useStore("documents");
  const datasets = useStore("datasets");
  const models = status?.gemini.models ?? [];
  const effectiveModel = settings.model || status?.gemini.defaultModel || "";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Settings" description="Workspace preferences are saved in this browser. API keys are configured on the server and never shown here." />

      <Panel title="Workspace" description="There is no account or sign-in. This workspace is private to the current browser.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Workspace name">
            {(id) => (
              <Input
                id={id}
                value={name ?? settings.workspaceName}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  if (name !== null && name.trim() && name.trim() !== settings.workspaceName) {
                    saveSettings({ workspaceName: name.trim() });
                    toast.success("Workspace name saved");
                  }
                  setName(null);
                }}
                className={inputClass}
              />
            )}
          </Field>
          <Field label="Theme">
            {(id) => (
              <NativeSelect id={id} value={mounted ? theme : "dark"} onChange={(e) => setTheme(e.target.value)}>
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="system">Match system</option>
              </NativeSelect>
            )}
          </Field>
        </div>
        <div className="mt-4 flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Default research depth</span>
          <Segmented
            label="Default research depth"
            value={settings.defaultDepth}
            onChange={(v) => saveSettings({ defaultDepth: v })}
            options={[
              { value: "quick", label: "Quick", hint: "3 fiscal years" },
              { value: "standard", label: "Standard", hint: "5 fiscal years" },
              { value: "deep", label: "Deep", hint: "10 fiscal years" },
            ]}
          />
        </div>
      </Panel>

      <Panel title="Gemini AI" description="Gemini writes the analysis. It runs only on the server; the browser never sees the API key.">
        {!status && !error && <Shimmer className="h-24" />}
        {error && (
          <p className="text-sm text-muted-foreground">
            The server status could not be loaded. <button type="button" className="underline" onClick={reload}>Try again</button>
          </p>
        )}
        {status && (
          <div className="divide-y divide-hairline">
            <StatusRow ok={status.gemini.configured} title={status.gemini.configured ? "API key configured on the server" : "API key not configured"}>
              {status.gemini.configured ? (
                "GEMINI_API_KEY is set. Its value is never sent to the browser."
              ) : (
                <ol className="mt-1 list-decimal space-y-1 pl-4">
                  <li>Create a file named <Code>.env.local</Code> in the project root.</li>
                  <li>Add <Code>GEMINI_API_KEY=your_key</Code> and <Code>GEMINI_MODEL=your_available_model_id</Code>.</li>
                  <li>Restart the server. On Vercel, add the same variables under Project Settings, Environment Variables.</li>
                </ol>
              )}
            </StatusRow>
            <StatusRow ok={Boolean(effectiveModel)} title={effectiveModel ? `Model in use: ${effectiveModel}` : "No model selected"}>
              {status.gemini.defaultModel ? <>Server default from <Code>GEMINI_MODEL</Code>: {status.gemini.defaultModel}.</> : <>No <Code>GEMINI_MODEL</Code> is set on the server. </>}
              {settings.model && " This browser overrides it."}
            </StatusRow>
          </div>
        )}
        {status?.gemini.configured && (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Model for this browser" hint={status.gemini.modelsError ? `Model list unavailable: ${status.gemini.modelsError}` : models.length ? `${models.length} models available to this API key.` : "Loading the models available to this API key."}>
              {(id) =>
                models.length ? (
                  <NativeSelect
                    id={id}
                    value={settings.model}
                    onChange={(e) => {
                      saveSettings({ model: e.target.value });
                      toast.success(e.target.value ? `Model set to ${e.target.value}` : "Using the server default model");
                    }}
                  >
                    <option value="">{status.gemini.defaultModel ? `Server default (${status.gemini.defaultModel})` : "Select a model"}</option>
                    {settings.model && !models.some((m) => m.id === settings.model) && <option value={settings.model}>{settings.model}</option>}
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>{m.displayName ? `${m.displayName} (${m.id})` : m.id}</option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input id={id} defaultValue={settings.model} placeholder="Model id" onBlur={(e) => saveSettings({ model: e.target.value.trim() })} className={cn(inputClass, "nums")} />
                )
              }
            </Field>
            <label className="flex items-start gap-3 self-start rounded-lg border border-input p-3 text-sm">
              <input type="checkbox" checked={settings.useSearchGrounding} onChange={(e) => saveSettings({ useSearchGrounding: e.target.checked })} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                <span className="font-medium text-ink">Add recent developments with Google Search grounding</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Optional. Adds one extra Gemini call per report and lists the web pages it cites. Only works if your model and key support search grounding; otherwise the section is left out and the report says so.</span>
              </span>
            </label>
          </div>
        )}
      </Panel>

      <Panel title="Financial data sources" description="Where figures come from, and what is not connected.">
        {status ? (
          <div className="divide-y divide-hairline">
            <StatusRow ok title="SEC EDGAR: connected, no key required">
              Company registry, filings and XBRL financial statements for US-registered companies. Historical annual data as reported.{" "}
              {!status.sec.identified && <>The SEC asks automated clients to identify themselves: set <Code>SEC_USER_AGENT</Code> to your name and email on the server before deploying.</>}
            </StatusRow>
            <StatusRow ok={status.quotes.configured} title={status.quotes.configured ? `Share prices: ${status.quotes.provider}` : "Share prices: not connected"}>
              {status.quotes.configured ? "End-of-day quotes, labelled as delayed. Not real time." : <>No price feed is connected, so prices and market multiples show as unavailable unless you enter a price yourself. Optional: set <Code>ALPHA_VANTAGE_API_KEY</Code> for delayed quotes.</>}
            </StatusRow>
            <StatusRow ok title="Manual entry and document upload: available">
              For companies outside SEC coverage. See Financial Analysis.
            </StatusRow>
          </div>
        ) : (
          <Shimmer className="h-24" />
        )}
      </Panel>

      <Panel id="data" title="Local data" description="Stored in this browser's IndexedDB. Clearing browser data for this site removes it.">
        <p className="nums text-sm text-muted-foreground">
          {research.items.length} research report{research.items.length === 1 ? "" : "s"}, {watchlist.items.length} watchlist compan{watchlist.items.length === 1 ? "y" : "ies"}, {documents.items.length} document{documents.items.length === 1 ? "" : "s"}, {datasets.items.length} manual dataset{datasets.items.length === 1 ? "" : "s"}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              const data = await exportWorkspace();
              download(`InvestIQ_workspace_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), format: "investiq-workspace/1", settings, ...data }, null, 2), "application/json");
              toast.success("Workspace exported");
            }}
          >
            <Download /> Export workspace as JSON
          </Button>
          <Button variant="destructive" onClick={() => setConfirmClear(true)}>
            <Trash2 /> Clear all local data
          </Button>
        </div>
      </Panel>

      <Disclaimer className="px-1" />

      <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear all local data?</DialogTitle>
            <DialogDescription>All research reports, watchlist entries, uploaded documents and manual datasets will be removed from this browser. This cannot be undone. Export the workspace first if you want a copy.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Keep my data</DialogClose>
            <Button
              variant="destructive"
              onClick={async () => {
                await clearAll();
                setConfirmClear(false);
                toast.success("All local data cleared");
              }}
            >
              Clear all local data
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
