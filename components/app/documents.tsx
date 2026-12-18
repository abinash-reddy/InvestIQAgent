"use client";

import { cn } from "cn";
import { BadgeCheck, CircleAlert, FileText, FileUp, Send, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, Notice, Shimmer, Spinner } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { DocumentAnswer } from "@/lib/ai/schemas";
import { type DocPage, selectPages } from "@/lib/documents";
import { formatDate } from "@/lib/format";
import { postJson } from "@/lib/research/client";
import { type StoredDocument, logActivity, put, remove } from "@/lib/storage/db";
import { useServerStatus, useSettings, useStore } from "@/lib/storage/hooks";

const QUESTIONS = ["What are the main revenue drivers?", "What changed compared with the previous year?", "What are the biggest risks?", "Explain the debt position.", "Summarize management guidance."];
const MAX_BYTES = 60 * 1024 * 1024;

/** Extracts text in the browser. The file itself never leaves the device; only page text is sent for a question. */
async function extract(file: File): Promise<string[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
    const { text } = await extractText(pdf, { mergePages: false });
    return (text as string[]).map((t) => t.replace(/[ \t]+/g, " ").trim());
  }
  if (/\.(txt|md|csv|htm|html)$/.test(name) || file.type.startsWith("text/")) {
    let raw = await file.text();
    if (/\.html?$/.test(name)) raw = raw.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
    const pages: string[] = [];
    const paras = raw.split(/\n{2,}/);
    let cur = "";
    for (const p of paras) {
      if (cur.length + p.length > 3500 && cur) {
        pages.push(cur.trim());
        cur = "";
      }
      cur += `${p}\n\n`;
    }
    if (cur.trim()) pages.push(cur.trim());
    return pages;
  }
  throw new Error("Unsupported file type. Upload a PDF, or a text, Markdown, CSV or HTML file.");
}

interface Answer extends DocumentAnswer {
  question: string;
  citations: (DocumentAnswer["citations"][number] & { verified: boolean })[];
  pagesRead: number;
  pagesTotal: number;
  truncated: boolean;
  at: string;
}

export function Documents() {
  const { items, loading } = useStore("documents");
  const settings = useSettings();
  const { status } = useServerStatus();
  const docs = [...items].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [askError, setAskError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ doc: string; page: number; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const active = docs.filter((d) => (selected ? selected.has(d.id) : true));

  async function addFiles(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      if (file.size > MAX_BYTES) {
        toast.error(`${file.name} is larger than 60 MB`);
        continue;
      }
      setUploading(file.name);
      try {
        const pages = await extract(file);
        const charCount = pages.reduce((n, p) => n + p.length, 0);
        const doc: StoredDocument = { id: crypto.randomUUID(), name: file.name, size: file.size, kind: file.type || "unknown", addedAt: new Date().toISOString(), pages, charCount };
        await put("documents", doc);
        await logActivity("document", `Uploaded ${file.name}`, "/analysis");
        if (charCount < 200) toast.warning(`${file.name}: almost no text could be extracted. Scanned PDFs need OCR first.`);
        else toast.success(`${file.name}: ${pages.length} page${pages.length === 1 ? "" : "s"} ready`);
      } catch (e) {
        toast.error(`${file.name}: ${(e as Error).message || "could not be read"}`);
      }
    }
    setUploading(null);
  }

  async function ask(q: string) {
    const text = q.trim();
    if (!text || asking) return;
    const pages: DocPage[] = active.flatMap((d) => d.pages.map((t, i) => ({ document: d.name, page: i + 1, text: t.slice(0, 60_000) })));
    if (!pages.some((p) => p.text.trim())) return void setAskError("The selected documents contain no extractable text.");
    setAsking(true);
    setAskError(null);
    try {
      // Keep the request small: pre-select the most relevant pages for very large documents.
      const pre = selectPages(pages, text, 900_000).pages;
      const res = await postJson<Omit<Answer, "question" | "at">>("/api/documents/ask", { question: text, pages: pre, model: settings.model || undefined });
      setAnswers((a) => [{ ...res, question: text, at: new Date().toISOString(), pagesTotal: pages.length }, ...a]);
      setQuestion("");
    } catch (e) {
      setAskError((e as Error).message);
    } finally {
      setAsking(false);
    }
  }

  const openPage = (docName: string, page: number) => {
    const d = docs.find((x) => x.name === docName);
    const text = d?.pages[page - 1];
    if (text !== undefined) setViewer({ doc: docName, page, text });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
          }}
          className={cn("rounded-xl border border-dashed p-6 text-center transition-colors", dragging ? "border-primary bg-accent" : "border-input")}
        >
          <FileUp className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium text-ink">Upload annual reports, filings or presentations</p>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">PDF, text, Markdown, CSV or HTML, up to 60 MB each. Text is extracted in your browser; files are not uploaded to a server.</p>
          <input ref={fileInput} type="file" multiple accept=".pdf,.txt,.md,.csv,.htm,.html,application/pdf,text/*" className="sr-only" id="doc-upload" onChange={(e) => e.target.files && addFiles(e.target.files).then(() => fileInput.current && (fileInput.current.value = ""))} />
          <Button className="mt-3" variant="outline" disabled={Boolean(uploading)} onClick={() => fileInput.current?.click()}>
            {uploading ? <Spinner /> : <FileUp />} {uploading ? `Reading ${uploading.slice(0, 24)}` : "Choose files"}
          </Button>
        </div>

        {loading ? (
          <Shimmer className="h-24" />
        ) : docs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No documents yet. Uploaded documents are stored in this browser only.</p>
        ) : (
          <ul className="space-y-2" aria-label="Uploaded documents">
            {docs.map((d) => {
              const on = selected ? selected.has(d.id) : true;
              return (
                <li key={d.id} className={cn("panel flex items-start gap-3 p-3", !on && "opacity-60")}>
                  <input
                    type="checkbox"
                    checked={on}
                    aria-label={`Include ${d.name} in questions`}
                    className="mt-1 size-4 accent-[var(--primary)]"
                    onChange={() => {
                      const next = new Set(selected ?? docs.map((x) => x.id));
                      if (next.has(d.id)) next.delete(d.id);
                      else next.add(d.id);
                      setSelected(next);
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{d.name}</p>
                    <p className="nums text-xs text-muted-foreground">
                      {d.pages.length} page{d.pages.length === 1 ? "" : "s"}, {d.size >= 1024 * 1024 ? `${(d.size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(d.size / 1024))} KB`}, added {formatDate(d.addedAt)}
                    </p>
                    {d.charCount < 200 && <p className="mt-0.5 flex items-center gap-1 text-xs text-caution"><CircleAlert className="size-3" /> No extractable text (scanned document)</p>}
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${d.name}`} className="text-muted-foreground hover:text-destructive" onClick={() => remove("documents", d.id).then(() => toast.success("Document deleted"))}>
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-4">
        {status && !status.gemini.configured && (
          <Notice tone="warn" title="Document questions need Gemini">Uploading and text extraction work now. Answering questions requires GEMINI_API_KEY on the server.</Notice>
        )}
        <form
          className="panel p-4"
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
        >
          <label htmlFor="doc-q" className="text-sm font-medium text-ink">Ask about {active.length === 1 ? active[0].name : `${active.length} documents`}</label>
          <div className="mt-2 flex items-end gap-2">
            <Textarea id="doc-q" rows={2} maxLength={1500} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What changed compared with the previous year?" disabled={!active.length} className="min-h-0 resize-none bg-card dark:bg-input/30" />
            <Button type="submit" size="icon-lg" aria-label="Ask" disabled={asking || !question.trim() || !active.length}>
              {asking ? <Spinner /> : <Send />}
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {QUESTIONS.map((q) => (
              <button key={q} type="button" disabled={asking || !active.length} onClick={() => ask(q)} className="rounded-full border border-input px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-50">
                {q}
              </button>
            ))}
          </div>
        </form>

        {askError && <Notice tone="error" title="No answer was generated">{askError}</Notice>}
        {asking && <Shimmer className="h-32" />}
        {!answers.length && !asking && !askError && (
          <EmptyState icon={FileText} title="Answers appear here">Each answer cites the pages it used, with a quote that is checked against the page text.</EmptyState>
        )}

        {answers.map((a) => (
          <article key={a.at} className="panel p-4">
            <p className="text-sm font-medium text-ink">{a.question}</p>
            {!a.answeredFromDocuments && <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-caution"><CircleAlert className="size-3.5" /> The documents do not fully answer this question</p>}
            <p className="mt-2 max-w-[72ch] whitespace-pre-wrap text-sm leading-relaxed">{a.answer}</p>
            {a.citations.length > 0 && (
              <div className="mt-3">
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Page references</p>
                <ul className="space-y-1.5">
                  {a.citations.map((c, i) => (
                    <li key={i} className="rounded-lg border border-hairline p-2.5 text-sm">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <button type="button" onClick={() => openPage(c.document, c.page)} className="nums font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-primary">
                          {c.document}, page {c.page}
                        </button>
                        {c.verified ? (
                          <span className="inline-flex items-center gap-1 text-fact"><BadgeCheck className="size-3.5" /> Quote found on page</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-caution"><CircleAlert className="size-3.5" /> Quote not found on this page: verify manually</span>
                        )}
                      </div>
                      <blockquote className="mt-1 border-l-2 border-border pl-2.5 text-muted-foreground">"{c.quote}"</blockquote>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {a.notCovered.length > 0 && (
              <div className="mt-3 text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">Not covered by the documents</p>
                <ul className="list-disc pl-4">{a.notCovered.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </div>
            )}
            <p className="mt-3 text-[11px] text-muted-foreground">
              AI-generated from {a.pagesRead} of {a.pagesTotal} pages{a.truncated ? " (the most relevant pages were selected because the documents are large)" : ""}. Verify against the document.
            </p>
          </article>
        ))}
      </div>

      <Dialog open={Boolean(viewer)} onOpenChange={(o) => !o && setViewer(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{viewer?.doc}, page {viewer?.page}</DialogTitle>
            <DialogDescription>Extracted text of the cited page</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-sm leading-relaxed">{viewer?.text || "This page has no extractable text."}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
