"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useAccess, useCore, useOrg, useSparkConfig } from "@spark/core";

/** Fired when the company's example benchmarks have just been saved: the list is read again. */
export const EXAMPLES_EVENT = "spark:example-benchmarks";

/** "nosector": the company's sector is unknown, ask for it. */
type Status = "idle" | "preparing" | "nosector" | "error";
const POLL_MS = 15_000;

// one request per company + sector in a page load, shared by every page
let status: Status = "idle";
let asking = "";
const listeners = new Set<() => void>();
const setStatus = (s: Status) => {
  status = s;
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const useExamplesStatus = () =>
  useSyncExternalStore(
    subscribe,
    () => status,
    () => "idle" as Status,
  );

async function ask(key: string, polls = 0) {
  asking = key;
  // a ready answer comes at once: show the loader only when they are being made
  const slow = setTimeout(() => asking === key && setStatus("preparing"), 1500);
  const r = await fetch("/api/transparency/benchmark-search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ examples: true }) }).catch(() => null);
  const body = (await r?.json().catch(() => ({}))) as { examples?: string } | undefined;
  clearTimeout(slow);
  // the company or its sector changed meanwhile
  if (asking !== key) return;
  if (body?.examples === "pending" && polls < 20) {
    setStatus("preparing");
    setTimeout(() => asking === key && void ask(key, polls + 1), POLL_MS);
    return;
  }
  if (body?.examples === "created" || (body?.examples === "ready" && polls)) window.dispatchEvent(new Event(EXAMPLES_EVENT));
  setStatus(body?.examples === "nosector" ? "nosector" : !r || r.status >= 500 ? "error" : "idle");
}

/** Try again after an error. */
export function retryExamples() {
  setStatus("preparing");
  void ask(asking);
}

/** The sector has just been given: they are about to be made. */
export const examplesComing = () => setStatus("preparing");

/**
 * Asks the server for the company's example benchmarks (free plan), from any page: the server makes
 * them once per sector. Renders nothing; goes inside the app shell.
 */
export function ExampleBenchmarks() {
  const { sector } = useOrg();
  const { viewer, hydrated } = useCore();
  const { allowed } = useAccess();
  const on = useSparkConfig().modules.some((m) => m.id === "transparency");
  const ready = hydrated && on && viewer && viewer.tenant !== "" && !viewer.impersonating && allowed("transparency.manage");
  const key = ready ? `${viewer.tenant ?? ""}|${sector.trim()}` : "";
  useEffect(() => {
    if (!key || asking === key) return;
    // a sector just typed is saved first
    const t = setTimeout(() => void ask(key), 2000);
    return () => clearTimeout(t);
  }, [key]);
  return null;
}
