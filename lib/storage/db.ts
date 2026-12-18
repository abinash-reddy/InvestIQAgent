"use client";

import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import type { DataPoint, ManualDataset } from "@/lib/data/types";
import type { SavedResearch } from "@/lib/research/types";

/**
 * Local workspace storage (IndexedDB). Everything a user saves stays in this
 * browser. The repository functions below are the only code that touches
 * IndexedDB, so a server database can replace them later without changes to
 * the pages.
 */

export interface WatchItem {
  id: string;
  cik?: string;
  name: string;
  ticker?: string;
  exchange?: string;
  addedAt: string;
  notes?: string;
  lastResearchedAt?: string;
  lastResearchId?: string;
  snapshot?: {
    periodLabel?: string;
    periodEnd?: string;
    revenue?: DataPoint;
    netIncome?: DataPoint;
    revenueGrowth?: DataPoint;
    latestFiling?: { form: string; filed: string; url: string };
    retrievedAt: string;
    error?: string;
  };
}

export interface StoredDocument {
  id: string;
  name: string;
  size: number;
  kind: string;
  addedAt: string;
  pages: string[];
  charCount: number;
}

export interface ActivityItem {
  id: string;
  at: string;
  kind: "research" | "watchlist" | "document" | "export" | "compare" | "dataset";
  text: string;
  href?: string;
}

interface Schema extends DBSchema {
  research: { key: string; value: SavedResearch };
  watchlist: { key: string; value: WatchItem };
  documents: { key: string; value: StoredDocument };
  datasets: { key: string; value: ManualDataset };
  activity: { key: string; value: ActivityItem };
}

export type StoreName = "research" | "watchlist" | "documents" | "datasets" | "activity";
type Value<S extends StoreName> = Schema[S]["value"];

let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  if (typeof indexedDB === "undefined") throw new Error("Local storage is not available in this browser.");
  dbPromise ??= openDB<Schema>("investiq", 1, {
    upgrade(d) {
      for (const name of ["research", "watchlist", "documents", "datasets", "activity"] as const) {
        if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath: "id" });
      }
    },
  });
  return dbPromise;
}

const CHANGE = "investiq:change";
function notify(store: StoreName) {
  window.dispatchEvent(new CustomEvent(CHANGE, { detail: store }));
  try {
    const bc = new BroadcastChannel("investiq");
    bc.postMessage(store);
    bc.close();
  } catch {}
}

export function subscribe(store: StoreName, fn: () => void): () => void {
  const onEvent = (e: Event) => (e as CustomEvent).detail === store && fn();
  window.addEventListener(CHANGE, onEvent);
  let bc: BroadcastChannel | null = null;
  try {
    bc = new BroadcastChannel("investiq");
    bc.onmessage = (e) => e.data === store && fn();
  } catch {}
  return () => {
    window.removeEventListener(CHANGE, onEvent);
    bc?.close();
  };
}

export async function getAll<S extends StoreName>(store: S): Promise<Value<S>[]> {
  return (await db()).getAll(store) as Promise<Value<S>[]>;
}
export async function getOne<S extends StoreName>(store: S, id: string): Promise<Value<S> | undefined> {
  return (await db()).get(store, id) as Promise<Value<S> | undefined>;
}
export async function put<S extends StoreName>(store: S, value: Value<S>): Promise<void> {
  await (await db()).put(store, value as never);
  notify(store);
}
export async function remove(store: StoreName, id: string): Promise<void> {
  await (await db()).delete(store, id);
  notify(store);
}
export async function clearAll(): Promise<void> {
  const d = await db();
  for (const s of ["research", "watchlist", "documents", "datasets", "activity"] as const) {
    await d.clear(s);
    notify(s);
  }
}

export async function logActivity(kind: ActivityItem["kind"], text: string, href?: string): Promise<void> {
  try {
    await put("activity", { id: crypto.randomUUID(), at: new Date().toISOString(), kind, text, href });
    const all = await getAll("activity");
    if (all.length > 120) {
      const old = all.sort((a, b) => a.at.localeCompare(b.at)).slice(0, all.length - 120);
      const d = await db();
      await Promise.all(old.map((o) => d.delete("activity", o.id)));
    }
  } catch {}
}

/** Saves a report and stamps any matching watchlist entry with the research date. */
export async function saveResearch(saved: SavedResearch): Promise<void> {
  await put("research", saved);
  const w = await getOne("watchlist", saved.report.company.id);
  if (w) await put("watchlist", { ...w, lastResearchedAt: saved.createdAt, lastResearchId: saved.id });
}

export async function exportWorkspace(): Promise<Record<StoreName, unknown[]>> {
  const out = {} as Record<StoreName, unknown[]>;
  for (const s of ["research", "watchlist", "documents", "datasets", "activity"] as const) out[s] = await getAll(s);
  return out;
}
