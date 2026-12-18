"use client";

import { cn } from "cn";
import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { CompanyMatch } from "@/lib/data/types";
import { Spinner } from "./bits";

/**
 * Company search against the SEC EDGAR registry. Accessible combobox:
 * arrow keys move, Enter selects, Escape closes.
 */
export function CompanySearch({
  onSelect,
  placeholder = "Search companies by name or ticker",
  className,
  inputClassName,
  autoFocus,
  exclude = [],
  clearOnSelect = true,
  ariaLabel = "Search companies",
}: {
  onSelect: (m: CompanyMatch) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  exclude?: string[];
  clearOnSelect?: boolean;
  ariaLabel?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ loading: boolean; matches: CompanyMatch[]; error: string | null; for: string }>({ loading: false, matches: [], error: null, for: "" });
  const [active, setActive] = useState(0);
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (!term) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setState((s) => ({ ...s, loading: true }));
      fetch(`/api/companies/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then(async (r) => {
          const j = await r.json();
          if (!r.ok) throw new Error(j.error?.message ?? "Search failed.");
          setState({ loading: false, matches: j.matches, error: null, for: term });
          setActive(0);
        })
        .catch((e: Error) => e.name !== "AbortError" && setState({ loading: false, matches: [], error: e.message, for: term }));
    }, 220);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const term = q.trim();
  const matches = term ? state.matches.filter((m) => !exclude.includes(m.cik)) : [];
  const choose = (m: CompanyMatch) => {
    onSelect(m);
    setOpen(false);
    setQ(clearOnSelect ? "" : `${m.name} (${m.ticker})`);
  };

  return (
    <div ref={box} className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        role="combobox"
        aria-expanded={open && !!term}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        value={q}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && matches[active]) {
            e.preventDefault();
            choose(matches[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        className={cn(
          "h-9 w-full rounded-lg border border-input bg-card pl-9 pr-9 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 dark:bg-input/30",
          inputClassName,
        )}
      />
      {state.loading && term && <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />}
      {open && term && (
        <div className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-lg border border-border bg-popover shadow-xl shadow-black/20">
          <ul id={listId} role="listbox" aria-label="Matching companies" className="max-h-72 overflow-y-auto p-1">
            {matches.map((m, i) => (
              <li
                key={`${m.cik}-${m.ticker}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(m);
                }}
                className={cn("flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm", i === active && "bg-accent text-accent-foreground")}
              >
                <span className="nums w-16 shrink-0 font-medium text-ink">{m.ticker}</span>
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                {m.exchange && <span className="shrink-0 text-xs text-muted-foreground">{m.exchange}</span>}
              </li>
            ))}
          </ul>
          {!matches.length && (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              {state.error ? state.error : state.loading || state.for !== term ? "Searching the SEC registry" : `No SEC-registered company matches "${term}".`}
            </p>
          )}
          <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">Source: SEC EDGAR company registry (US filers)</p>
        </div>
      )}
    </div>
  );
}
