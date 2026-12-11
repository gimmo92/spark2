"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { Doc, NavItem, SparkConfig } from "../config";
import type { ViewerDTO } from "../data/sync";

/**
 * Demo mode (`SparkConfig.demo`, e.g. the free plan): the whole app on an invented company, opened from
 * the "Demo" button next to a locked menu entry. It lives only in this browser tab: the data store never
 * loads or saves, and every call to the app's own /api is answered here (`installDemoApi`), so nothing of
 * the real company is read or changed.
 */

const KEY = "spark.demo";
/** Fired when the demo is asked something it has no answer for. */
export const DEMO_UNAVAILABLE = "spark:demo-unavailable";

type Data = Record<string, Doc[]>;

export interface DemoRequest {
  /** Path under the app, e.g. "/api/workflow". */
  path: string;
  method: string;
  params: URLSearchParams;
  body: Record<string, unknown>;
  /** The demo company's records as they are now. */
  data: Data;
  viewer: ViewerDTO;
  /** Adds or replaces records of a collection. */
  write: (collection: string, docs: Doc[]) => void;
}
export type DemoAnswer = { status?: number; body: unknown };

/** An invented company: its config (modules on, menu unlocked, `seed` = its data), who the visitor is, the answers to /api calls. */
export interface DemoCompany {
  config: SparkConfig;
  viewer: ViewerDTO;
  /** undefined = not available in the demo. */
  api: (request: DemoRequest) => DemoAnswer | undefined | Promise<DemoAnswer | undefined>;
}

export interface DemoSource {
  /** Pages (hrefs of the menu) the demo can show: they get the Demo button while locked. */
  pages: string[];
  /** Loaded only when the demo is opened. */
  load: () => Promise<DemoCompany>;
}

const inDemo = () => {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

/** Forget the demo (sign-out); the page must be reloaded to see the real app. */
export function clearDemo() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

/** Open a page of the demo company. Full page load, so nothing of the real company stays in memory. */
export function openDemo(href: string) {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    return;
  }
  window.location.assign(href);
}

export function leaveDemo() {
  clearDemo();
  // a full load on purpose: the demo must not survive in memory
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/");
}

/** The menu with the demo's pages unlocked. */
export function unlockNav(nav: NavItem[], pages: string[]): NavItem[] {
  return nav.map((i) =>
    "children" in i
      ? { ...i, locked: false, children: i.children.map((c) => (pages.includes(c.href) ? { ...c, locked: false } : c)) }
      : pages.includes(i.href)
        ? { ...i, locked: false }
        : i,
  );
}

/** Where the Demo button of a locked menu entry goes (undefined = no demo for it). */
export function demoHref(source: DemoSource | undefined, item: NavItem | { href: string }): string | undefined {
  if (!source) return undefined;
  const hrefs = "children" in item ? item.children.map((c) => c.href) : [item.href];
  return hrefs.find((h) => source.pages.includes(h));
}

/** Live access to the demo's data store (set by the DataProvider). */
let store: { read: () => Data; write: (collection: string, docs: Doc[]) => void } | null = null;
export const setDemoStore = (s: typeof store) => {
  store = s;
};

let opened: DemoCompany | null = null;
let installed = false;

/** From now on this page's calls to its own /api never leave the browser (login excepted). Calls of the real app, still mounted while the demo loads, get no answer. */
function installDemoApi() {
  if (installed) return;
  installed = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/") || url.pathname.startsWith("/api/auth/")) return real(input, init);
    const demo = opened;
    if (!demo) return new Promise<Response>(() => {});
    // a short wait, as a server would take (and the data store is ready)
    await new Promise((r) => setTimeout(r, 200));
    let body: Record<string, unknown> = {};
    try {
      if (typeof init?.body === "string") body = JSON.parse(init.body) as Record<string, unknown>;
    } catch {}
    const answer = await demo.api({
      path: url.pathname,
      method: (init?.method ?? "GET").toUpperCase(),
      params: url.searchParams,
      body,
      data: store?.read() ?? {},
      viewer: demo.viewer,
      write: (c, docs) => store?.write(c, docs),
    });
    if (!answer) window.dispatchEvent(new Event(DEMO_UNAVAILABLE));
    const { status, body: out } = answer ?? { status: 503, body: { error: "demo" } };
    return new Response(JSON.stringify(out), { status: status ?? 200, headers: { "Content-Type": "application/json" } });
  };
}

// as soon as the page loads: the real app's first effects run before React knows about the demo
if (typeof window !== "undefined" && inDemo()) installDemoApi();

const never = () => () => {};

/** null = the real app; "loading" = the demo is on its way. */
export function useDemo(source: DemoSource | undefined): DemoCompany | "loading" | null {
  const on = useSyncExternalStore(never, inDemo, () => false) && !!source;
  const [loaded, setLoaded] = useState<DemoCompany | null>(null);
  useEffect(() => {
    if (!on || !source) return;
    let live = true;
    installDemoApi();
    source
      .load()
      .then((c) => {
        if (!live) return;
        opened = c;
        setLoaded(c);
      })
      .catch(() => live && leaveDemo());
    return () => {
      live = false;
    };
  }, [on, source]);
  return on ? (loaded ?? "loading") : null;
}
