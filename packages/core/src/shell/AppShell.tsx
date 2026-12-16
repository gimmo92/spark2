"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DatabaseZap, LogOut, Menu, VenetianMask, X } from "lucide-react";
import { Sidebar, SparkLogo } from "./Sidebar";
import type { SparkConfig } from "../config";
import { SparkProvider, useCore } from "./SparkProvider";
import { RouteGuard } from "../access/navAccess";
import { tr } from "../i18n/i18n";
import { TenantBar, TenantPicker } from "../people/TenantsPage";
import { SparkPanel } from "../spark/SparkPanel";
import { CompanyOnboarding } from "../people/CompanyProfile";
import { impersonate } from "../spark/impersonate";
import { useDemo } from "../demo/demo";
import { DemoBar, DemoLoading } from "../demo/ui";
import type { ViewerDTO } from "../data/sync";

function Toasts() {
  const { toasts } = useCore();
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-[60] flex print:hidden -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="animate-dialog rounded-xl bg-ink px-4 py-2.5 text-[12.5px] font-semibold text-white shadow-lg"
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

function DataBanner() {
  const { dataSource, dataMessage, viewer } = useCore();
  if ((dataSource !== "local" && dataSource !== "denied") || !dataMessage) return null;
  if (viewer?.staff && !viewer.tenant) return null; // the tenant list is shown instead
  return (
    <div role="status" className="mb-3 flex items-center gap-2 rounded-xl border border-amber-200 print:hidden bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">
      <DatabaseZap className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">{tr(dataMessage)}</span>
      {dataSource === "local" && (
      <Link href="/login?next=/" className="shrink-0 rounded-lg px-2 py-1 text-amber-900 underline hover:bg-amber-100">{tr("Accedi")}</Link>
      )}
    </div>
  );
}

/** Spark staff viewing the app as a user: whose app this is, and the way out. */
function ImpersonationBar() {
  const { viewer } = useCore();
  const [leaving, setLeaving] = useState(false);
  if (!viewer?.impersonating) return null;
  const { name, email } = viewer.impersonating;
  return (
    <div role="status" className="sticky top-0 z-40 mb-3 flex items-center gap-2 rounded-xl bg-ink px-3 py-2 text-[12.5px] text-white shadow-md print:hidden">
      <VenetianMask className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        {tr("Stai impersonando")} <span className="font-semibold">{name}</span> <span className="text-white/70">· {email} · {tr("sola lettura")}</span>
      </span>
      <button
        type="button"
        disabled={leaving}
        onClick={() => {
          setLeaving(true);
          void impersonate(null, "/").then((ok) => ok || setLeaving(false));
        }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-semibold text-ink hover:bg-white/90 disabled:opacity-60"
      >
        <LogOut className="h-3.5 w-3.5" /> {tr("Esci dall'impersonificazione")}
      </button>
    </div>
  );
}

/** Multi-tenant apps: staff pick a tenant first, then see which one they are working on. */
function TenantGate({ multiTenant, showBar, children }: { multiTenant: boolean; showBar: boolean; children: React.ReactNode }) {
  const { viewer } = useCore();
  if (!multiTenant || !viewer?.staff) return <>{children}</>;
  if (!viewer.tenant)
    return (
      <Suspense fallback={null}>
        <NoTenant>{children}</NoTenant>
      </Suspense>
    );
  if (!showBar) return <>{children}</>;
  return (
    <>
      <TenantBar name={viewer.tenantName} />
      {children}
    </>
  );
}

/** Staff with no company picked: the panel (home, /spark), or "pick the company" on a company page. Ruoli di mercato needs no company. */
function NoTenant({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith("/spark/mercato")) return <>{children}</>;
  return pathname === "/" || pathname.startsWith("/spark") ? <SparkPanel /> : <TenantPicker path={pathname} />;
}

/** Pages shown full screen, without the side menu (they carry their own way back). */
export const FOCUS_PATHS = ["/workflow/modifica", "/workflow/assistente"];

/** Hides the side menu on focus pages. Reads the path, so it sits in Suspense with the menu as fallback (no layout shift elsewhere). */
function NotFocus({ children }: { children: React.ReactNode }) {
  return FOCUS_PATHS.includes(usePathname()) ? null : <>{children}</>;
}

function WithoutFocus({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={children}>
      <NotFocus>{children}</NotFocus>
    </Suspense>
  );
}

/** Authenticated app frame: sidebar, data banner, toasts. Rendered by each app's (app)/layout via a client wrapper. */
export function AppShell({ config, children }: { config: SparkConfig; children: React.ReactNode }) {
  const demo = useDemo(config.demo);
  if (demo === "loading") return <DemoLoading />;
  // the keys keep the two apps apart: nothing of one survives in the other
  if (demo)
    return (
      <Frame key="demo" config={demo.config} demoViewer={demo.viewer}>
        {children}
      </Frame>
    );
  return (
    <Frame key="app" config={config}>
      {children}
    </Frame>
  );
}

function Frame({ config, demoViewer, children }: { config: SparkConfig; demoViewer?: ViewerDTO; children: React.ReactNode }) {
  const [drawer, setDrawer] = useState(false);

  return (
    <SparkProvider config={config} demoViewer={demoViewer}>
      <div className="flex min-h-screen">
        {/* desktop sidebar */}
        <WithoutFocus>
          <aside className={`sticky top-0 hidden h-screen shrink-0 p-3 pr-0 lg:block print:hidden ${config.demo ? "w-[256px]" : "w-[232px]"}`}>
            <div className="card h-full overflow-hidden !rounded-2xl">
              <Suspense fallback={null}>
                <Sidebar />
              </Suspense>
            </div>
          </aside>
        </WithoutFocus>

        {/* mobile drawer */}
        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="animate-fade absolute inset-0 bg-ink/30" onClick={() => setDrawer(false)} />
            <div className="animate-pop absolute inset-y-0 left-0 w-[240px] bg-white shadow-xl">
              <button
                type="button"
                aria-label={tr("Chiudi menu")}
                onClick={() => setDrawer(false)}
                className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-canvas"
              >
                <X className="h-5 w-5" />
              </button>
              <Suspense fallback={null}>
                <Sidebar onNavigate={() => setDrawer(false)} />
              </Suspense>
            </div>
          </div>
        )}

        <div className="min-w-0 flex-1">
          <WithoutFocus>
            <header className="flex items-center gap-3 px-4 pt-4 lg:hidden print:hidden">
              <button
                type="button"
                aria-label={tr("Apri menu")}
                onClick={() => setDrawer(true)}
                className="card grid h-10 w-10 place-items-center"
              >
                <Menu className="h-5 w-5" />
              </button>
              <SparkLogo className="h-6 w-5" />
              <span className="font-semibold">{config.appName}</span>
            </header>
          </WithoutFocus>
          <main className="px-4 py-5 lg:px-6 lg:py-4 print:p-0">
            {demoViewer && <DemoBar />}
            <ImpersonationBar />
            <DataBanner />
            <TenantGate multiTenant={!!config.multiTenant} showBar={config.tenantBar !== false}>
              <Suspense fallback={null}>
                <RouteGuard>{children}</RouteGuard>
              </Suspense>
            </TenantGate>
          </main>
        </div>
      </div>
      {config.onboarding && <CompanyOnboarding />}
      <Toasts />
    </SparkProvider>
  );
}
