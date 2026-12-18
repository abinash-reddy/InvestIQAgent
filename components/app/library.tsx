"use client";

import { cn } from "cn";
import { FileJson, FileSpreadsheet, FileText, FolderOpen, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, PageHeader, Shimmer } from "@/components/app/bits";
import { AiStatusBadge } from "@/components/app/dashboard";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { exportCsv, exportJson, exportPdf } from "@/lib/export";
import { formatDateTime, formatPoint } from "@/lib/format";
import type { SavedResearch } from "@/lib/research/types";
import { logActivity, remove } from "@/lib/storage/db";
import { useStore } from "@/lib/storage/hooks";

/** "research" lists every project; "reports" lists reports with their export actions. */
export function Library({ mode }: { mode: "research" | "reports" }) {
  const { items, loading, error } = useStore("research");
  const [filter, setFilter] = useState("");
  const [toDelete, setToDelete] = useState<SavedResearch | null>(null);
  const all = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const f = filter.trim().toLowerCase();
  const list = all.filter((r) => !f || `${r.report.company.name} ${r.report.company.ticker ?? ""} ${r.report.company.industry ?? ""}`.toLowerCase().includes(f));

  const doExport = async (kind: "PDF" | "CSV" | "JSON", r: SavedResearch) => {
    try {
      await (kind === "PDF" ? exportPdf(r.report) : kind === "CSV" ? exportCsv(r.report) : exportJson(r.report));
      toast.success(`${kind} exported`);
      logActivity("export", `Exported ${r.report.company.name} as ${kind}`, `/research/${r.id}`);
    } catch (e) {
      toast.error(`${kind} export failed: ${(e as Error).message}`);
    }
  };

  return (
    <div>
      <PageHeader
        title={mode === "research" ? "My research" : "Reports"}
        description={mode === "research" ? "Every research project saved in this browser, with your notes." : "Saved research reports, ready to open, print or export as PDF, CSV or JSON."}
        actions={
          <Link href="/research/new" className={buttonVariants()}>
            New research
          </Link>
        }
      />
      {all.length > 0 && (
        <div className="relative mb-4 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by company, ticker or industry" aria-label="Filter research" className="h-9 bg-card pl-9 dark:bg-input/30" />
        </div>
      )}
      {loading ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Shimmer key={i} className="h-20" />)}</div>
      ) : error ? (
        <EmptyState icon={FolderOpen} title="Local storage is unavailable">{error} Private browsing modes can block it.</EmptyState>
      ) : all.length === 0 ? (
        <EmptyState icon={FolderOpen} title={mode === "research" ? "No research yet" : "No reports yet"} action={<Link href="/research/new" className={buttonVariants()}>Start new research</Link>}>
          Research a company and its report is saved here automatically. Reports stay in this browser.
        </EmptyState>
      ) : list.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Nothing matches "{filter}".</p>
      ) : (
        <ul className="space-y-2">
          {list.map((r) => {
            const { company, financials, ai } = r.report;
            const latest = financials.periods.at(-1);
            return (
              <li key={r.id} className="panel flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
                <Link href={`/research/${r.id}`} className="flex min-w-0 flex-1 basis-64 items-center gap-4 rounded-md">
                  <span className="nums grid h-10 w-16 shrink-0 place-items-center rounded-md bg-muted text-xs font-semibold text-ink">{company.ticker ?? "N/A"}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium text-ink">{company.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {formatDateTime(r.createdAt)}, <span className="capitalize">{r.report.request.depth}</span> depth{ai.model ? `, ${ai.model}` : ""}
                    </span>
                    {mode === "research" && r.notes && <span className="mt-1 block truncate text-xs italic text-muted-foreground">Note: {r.notes}</span>}
                  </span>
                </Link>
                <span className="nums hidden text-right text-xs text-muted-foreground md:block">
                  <span className="block text-sm text-foreground">{latest ? formatPoint(latest.metrics.revenue, "money") : "Data unavailable"}</span>
                  {latest ? `Revenue ${latest.label}` : "No financials"}
                </span>
                <AiStatusBadge r={r} />
                <div className="flex items-center gap-1">
                  {mode === "reports" && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => doExport("PDF", r)}><FileText /> PDF</Button>
                      <Button variant="outline" size="sm" onClick={() => doExport("CSV", r)}><FileSpreadsheet /> CSV</Button>
                      <Button variant="outline" size="sm" onClick={() => doExport("JSON", r)}><FileJson /> JSON</Button>
                    </>
                  )}
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete research on ${company.name}`} onClick={() => setToDelete(r)} className={cn("text-muted-foreground hover:text-destructive")}>
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={Boolean(toDelete)} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this research?</DialogTitle>
            <DialogDescription>The report on {toDelete?.report.company.name}, its notes and its assistant conversation will be removed from this browser. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Keep it</DialogClose>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!toDelete) return;
                await remove("research", toDelete.id);
                toast.success("Research deleted");
                setToDelete(null);
              }}
            >
              Delete research
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
