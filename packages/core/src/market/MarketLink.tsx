"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, LineChart } from "lucide-react";
import { tr } from "../i18n/i18n";

/** Entry to "Ruoli di mercato" in the Pannello Spark, only in apps that have the route (/api/market). */
export function MarketLink() {
  const [state, setState] = useState<"none" | "off" | "on">("none");
  useEffect(() => {
    fetch("/api/market", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { configured?: boolean } | null) => setState(b ? (b.configured ? "on" : "off") : "none"))
      .catch(() => setState("none"));
  }, []);
  if (state === "none") return null;
  const body = (
    <>
      <LineChart className="h-4 w-4 text-brand" />
      <span className="flex-1 text-[13px] font-semibold">{tr("Ruoli di mercato")}</span>
      {state === "off" ? <span className="text-[12px] text-muted">{tr("Non configurato")}</span> : <ChevronRight className="h-4 w-4 text-muted" />}
    </>
  );
  return state === "on" ? (
    <Link href="/spark/mercato" className="card flex items-center gap-2 p-4 hover:bg-canvas/60">
      {body}
    </Link>
  ) : (
    <div className="card flex items-center gap-2 p-4 opacity-70">{body}</div>
  );
}
