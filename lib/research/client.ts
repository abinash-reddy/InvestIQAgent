"use client";

import type { ResearchEvent } from "./types";

/** Posts a research request and yields the server's progress events as they stream in. */
export async function streamResearch(body: unknown, onEvent: (e: ResearchEvent) => void, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    onEvent({ type: "error", code: "network", message: "The server could not be reached. Check your connection and try again." });
    return;
  }
  if (!res.ok || !res.body) {
    let message = `The server returned an error (HTTP ${res.status}).`;
    try {
      message = (await res.json()).error?.message ?? message;
    } catch {}
    onEvent({ type: "error", code: "http", message });
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  const handle = (line: string) => {
    if (!line.trim()) return;
    try {
      const event = JSON.parse(line) as ResearchEvent;
      if (event.type !== "stage") finished = true;
      onEvent(event);
    } catch {}
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(handle);
    }
    handle(buffer);
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
  }
  if (!finished && !signal?.aborted) onEvent({ type: "error", code: "interrupted", message: "The connection closed before the research finished. No report was produced. Try again." });
}

export async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch {
    throw new Error("The server could not be reached. Check your connection and try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message ?? `The server returned an error (HTTP ${res.status}).`);
  return json as T;
}
