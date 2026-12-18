"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Depth } from "@/lib/ai/schemas";
import { type StoreName, getAll, getOne, subscribe } from "./db";
import type { ActivityItem, StoredDocument, WatchItem } from "./db";
import type { ManualDataset } from "@/lib/data/types";
import type { SavedResearch } from "@/lib/research/types";

type ValueOf<S extends StoreName> = S extends "research" ? SavedResearch : S extends "watchlist" ? WatchItem : S extends "documents" ? StoredDocument : S extends "datasets" ? ManualDataset : ActivityItem;

/** Live list of everything in a store. `loading` is true until the first read finishes. */
export function useStore<S extends StoreName>(store: S): { items: ValueOf<S>[]; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ items: ValueOf<S>[]; loading: boolean; error: string | null }>({ items: [], loading: true, error: null });
  const load = useCallback(() => {
    getAll(store)
      .then((items) => setState({ items: items as ValueOf<S>[], loading: false, error: null }))
      .catch((e: Error) => setState({ items: [], loading: false, error: e.message }));
  }, [store]);
  useEffect(() => {
    load();
    return subscribe(store, load);
  }, [store, load]);
  return state;
}

export function useRecord<S extends StoreName>(store: S, id: string | undefined): { item: ValueOf<S> | undefined; loading: boolean } {
  const [state, setState] = useState<{ item: ValueOf<S> | undefined; loading: boolean }>({ item: undefined, loading: true });
  useEffect(() => {
    if (!id) return;
    let live = true;
    const load = () =>
      getOne(store, id)
        .then((item) => live && setState({ item: item as ValueOf<S> | undefined, loading: false }))
        .catch(() => live && setState({ item: undefined, loading: false }));
    load();
    const off = subscribe(store, load);
    return () => {
      live = false;
      off();
    };
  }, [store, id]);
  return state;
}

/* ---------- Settings (localStorage) ---------- */

export interface Settings {
  workspaceName: string;
  model: string;
  defaultDepth: Depth;
  useSearchGrounding: boolean;
}
export const DEFAULT_SETTINGS: Settings = { workspaceName: "My workspace", model: "", defaultDepth: "standard", useSearchGrounding: false };
const KEY = "investiq.settings";
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: Settings } = { raw: null, value: DEFAULT_SETTINGS };

function read(): Settings {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (raw !== cache.raw) {
    let parsed: Partial<Settings> = {};
    try {
      parsed = raw ? JSON.parse(raw) : {};
    } catch {}
    cache = { raw, value: { ...DEFAULT_SETTINGS, ...parsed } };
  }
  return cache.value;
}

export function saveSettings(patch: Partial<Settings>) {
  const next = { ...read(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  listeners.forEach((l) => l());
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      window.addEventListener("storage", fn);
      return () => {
        listeners.delete(fn);
        window.removeEventListener("storage", fn);
      };
    },
    read,
    () => DEFAULT_SETTINGS,
  );
}

/** Server integration status, fetched once per page. */
export interface ServerStatus {
  gemini: { configured: boolean; defaultModel: string | null; models?: { id: string; displayName?: string }[]; modelsError?: string };
  sec: { identified: boolean };
  quotes: { configured: boolean; provider: string | null };
}
export function useServerStatus(withModels = false): { status: ServerStatus | null; error: boolean; reload: () => void } {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [error, setError] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/status${withModels ? "?models=1" : ""}`)
      .then((r) => r.json())
      .then((j) => live && (setStatus(j), setError(false)))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [withModels, n]);
  return { status, error, reload: () => setN((x) => x + 1) };
}

/** True after hydration. Lets client-only values (theme, storage) render without a mismatch. */
export function useMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
