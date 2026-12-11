"use client";

import { useEffect } from "react";
import { useAccess, useCore, useOrg, useSparkConfig } from "@spark/core";

/** Fired when the company's example benchmarks have just been saved: the list is read again. */
export const EXAMPLES_EVENT = "spark:example-benchmarks";

/** Companies + sectors already asked for in this page load. */
const asked = new Set<string>();

/**
 * Asks the server for the company's example benchmarks (free plan) as soon as its sector is known,
 * from any page: the server makes them once per sector. Renders nothing; goes inside the app shell.
 */
export function ExampleBenchmarks() {
  const { sector } = useOrg();
  const { viewer, hydrated } = useCore();
  const { allowed } = useAccess();
  const on = useSparkConfig().modules.some((m) => m.id === "transparency");
  const key = hydrated && on && viewer && !viewer.impersonating && allowed("transparency.manage") && sector.trim() ? `${viewer.tenant ?? ""}|${sector.trim()}` : "";
  useEffect(() => {
    if (!key || asked.has(key)) return;
    // the sector just typed in the wizard is saved first
    const t = setTimeout(() => {
      asked.add(key);
      fetch("/api/transparency/benchmark-search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ examples: true }) })
        .then(async (r) => {
          const body = (await r.json().catch(() => ({}))) as { examples?: string };
          if (body.examples === "created") window.dispatchEvent(new Event(EXAMPLES_EVENT));
        })
        .catch(() => asked.delete(key));
    }, 3000);
    return () => clearTimeout(t);
  }, [key]);
  return null;
}
