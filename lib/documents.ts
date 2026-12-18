/** Page selection and citation checking for document Q&A. Pure functions, shared by server and tests. */

export interface DocPage {
  document: string;
  page: number;
  text: string;
}

const STOP = new Set("the a an and or of to in on for with is are was were be been by at as it its this that these those from what which how why did does do has have had their our your not no than then compared main biggest explain summarize summarise".split(" "));
const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((t) => !STOP.has(t)) ?? [];

/** Synonyms that make common finance questions find the right pages. */
const EXPAND: Record<string, string[]> = {
  debt: ["borrowings", "notes", "credit", "maturities", "indebtedness", "leverage"],
  risks: ["risk", "uncertainties", "adverse"],
  risk: ["risks", "uncertainties", "adverse"],
  guidance: ["outlook", "expect", "expects", "forecast", "anticipate"],
  revenue: ["revenues", "sales", "segment"],
  drivers: ["growth", "increase", "driven", "segment"],
  changed: ["increase", "decrease", "compared", "prior", "year"],
  margin: ["margins", "gross", "operating"],
  cash: ["liquidity", "flows"],
};

/**
 * Chooses which pages to send to the model. Small documents go whole; large
 * ones are ranked by term overlap with the question (TF-IDF style) and the
 * best pages are kept in reading order, within a character budget.
 */
export function selectPages(pages: DocPage[], question: string, budget = 220_000): { pages: DocPage[]; truncated: boolean } {
  const usable = pages.filter((p) => p.text.trim().length > 0);
  const total = usable.reduce((n, p) => n + p.text.length, 0);
  if (total <= budget) return { pages: usable, truncated: false };
  const q = new Set(tokens(question).flatMap((t) => [t, ...(EXPAND[t] ?? [])]));
  const df = new Map<string, number>();
  const pageTokens = usable.map((p) => {
    const counts = new Map<string, number>();
    for (const t of tokens(p.text)) if (q.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const t of counts.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return counts;
  });
  const scored = usable.map((p, i) => {
    let score = 0;
    for (const [t, c] of pageTokens[i]) score += (1 + Math.log(c)) * Math.log(1 + usable.length / (df.get(t) ?? 1));
    return { p, i, score: score / Math.sqrt(1 + p.text.length / 3000) };
  });
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const chosen = new Set<number>();
  let used = 0;
  for (const s of ranked) {
    if (used + s.p.text.length > budget) continue;
    chosen.add(s.i);
    used += s.p.text.length;
    if (used > budget * 0.95) break;
  }
  return { pages: usable.filter((_, i) => chosen.has(i)), truncated: true };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** True when the quoted text really appears on the cited page (ignoring punctuation and spacing). */
export function quoteAppears(quote: string, pageText: string): boolean {
  const q = norm(quote);
  if (q.length < 8) return false;
  const t = norm(pageText);
  if (t.includes(q)) return true;
  // Tolerate small differences: require a long contiguous run of the quote's words.
  const words = q.split(" ");
  if (words.length < 6) return false;
  for (let i = 0; i + 6 <= words.length; i++) if (t.includes(words.slice(i, i + 6).join(" "))) return true;
  return false;
}
