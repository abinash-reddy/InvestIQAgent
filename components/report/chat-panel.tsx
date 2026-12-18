"use client";

import { cn } from "cn";
import { BookOpen, CircleHelp, Send, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { postJson } from "@/lib/research/client";
import { chatContext } from "@/lib/research/context";
import type { ChatMessage, ChatSegment, SavedResearch } from "@/lib/research/types";
import { put } from "@/lib/storage/db";
import { useSettings } from "@/lib/storage/hooks";

const SUGGESTIONS = [
  "Explain this company's business model.",
  "What drove the change in operating margin?",
  "Explain its debt position.",
  "Compare its financial performance with competitors.",
  "What assumptions drive the valuation?",
  "What information is still missing?",
];

const SEGMENT = {
  fact: { label: "Sourced fact", icon: BookOpen, cls: "border-fact/50", tag: "text-fact" },
  view: { label: "AI interpretation", icon: Sparkles, cls: "border-primary/50", tag: "text-accent-foreground" },
  missing: { label: "Missing information", icon: CircleHelp, cls: "border-caution/60", tag: "text-caution" },
} as const;

function Segments({ segments }: { segments: ChatSegment[] }) {
  return (
    <div className="space-y-2.5">
      {segments.map((s, i) => {
        const m = SEGMENT[s.kind];
        return (
          <div key={i} className={cn("border-l-2 pl-3", m.cls)}>
            <p className={cn("mb-0.5 flex items-center gap-1 text-[11px] font-medium", m.tag)}>
              <m.icon className="size-3" /> {m.label}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{s.text}</p>
          </div>
        );
      })}
    </div>
  );
}

export function ChatPanel({ saved, className }: { saved: SavedResearch; className?: string }) {
  const settings = useSettings();
  const [messages, setMessages] = useState<ChatMessage[]>(saved.chat ?? []);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const context = useMemo(() => chatContext(saved.report), [saved.report]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  const persist = (next: ChatMessage[]) => put("research", { ...saved, chat: next.filter((m) => !m.error), updatedAt: new Date().toISOString() }).catch(() => {});

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history = messages.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    const withUser: ChatMessage[] = [...messages, { role: "user", text: q, at: new Date().toISOString() }];
    setMessages(withUser);
    setInput("");
    setBusy(true);
    try {
      const res = await postJson<{ text: string; segments: ChatSegment[]; toolsUsed: string[] }>("/api/chat", { context, question: q, history, model: settings.model || undefined });
      const next: ChatMessage[] = [...withUser, { role: "assistant", text: res.text, segments: res.segments, toolsUsed: res.toolsUsed, at: new Date().toISOString() }];
      setMessages(next);
      persist(next);
    } catch (e) {
      setMessages([...withUser, { role: "assistant", text: (e as Error).message, at: new Date().toISOString(), error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">Research assistant</p>
          <p className="truncate text-xs text-muted-foreground">Answers from this report's data for {saved.report.company.name}</p>
        </div>
        {messages.length > 0 && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Clear conversation"
            onClick={() => {
              setMessages([]);
              persist([]);
            }}
          >
            <Trash2 />
          </Button>
        )}
      </div>

      <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
        {messages.length === 0 && (
          <div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Ask about the business, the numbers or what is missing. Answers separate sourced facts from AI interpretation, and can pull a competitor's filings from SEC EDGAR.
            </p>
            <ul className="mt-3 space-y-1.5">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button type="button" onClick={() => ask(s)} className="w-full rounded-lg border border-input px-3 py-2 text-left text-sm text-foreground transition-colors hover:border-primary hover:bg-accent">
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="ml-8 rounded-xl rounded-br-sm bg-primary px-3.5 py-2.5 text-sm leading-relaxed text-primary-foreground">{m.text}</div>
          ) : m.error ? (
            <div key={i} role="alert" className="rounded-lg border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-sm leading-relaxed">
              <p className="font-medium text-ink">No answer was generated</p>
              <p className="text-foreground">{m.text}</p>
            </div>
          ) : (
            <div key={i} className="space-y-2">
              <Segments segments={m.segments?.length ? m.segments : [{ kind: "view", text: m.text }]} />
              {!!m.toolsUsed?.length && <p className="text-[11px] text-muted-foreground">Looked up: {m.toolsUsed.join(", ")}</p>}
            </div>
          ),
        )}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Reading the report data
          </p>
        )}
      </div>

      <form
        className="border-t border-hairline p-3"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <div className="flex items-end gap-2">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={2}
            maxLength={2000}
            aria-label="Ask the research assistant"
            placeholder="Ask about this company"
            className="min-h-0 resize-none bg-card dark:bg-input/30"
          />
          <Button type="submit" size="icon-lg" disabled={busy || !input.trim()} aria-label="Send question">
            <Send />
          </Button>
        </div>
        <p className="mt-2 text-[11px] leading-snug text-muted-foreground">Research support only. Not financial advice.</p>
      </form>
    </div>
  );
}
