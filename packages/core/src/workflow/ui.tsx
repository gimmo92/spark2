"use client";

import { ArrowRightLeft, Bell, Clock, Database, FileSignature, FileText, Play, Send, Split, TrendingUp, UserCheck, Zap, type LucideIcon } from "lucide-react";
import { localeTag, tr } from "../i18n/i18n";
import { RUN_STATUSES, kindInfo, roleLabel, type RunStatus, type StepKind, type WfStatus, type WorkflowDef, type WfStep } from "./model";

export type IconKind = StepKind | "avvio" | "riassegnato" | "escalation";
export const KIND_ICON: Record<IconKind, LucideIcon> = {
  avvio: Play,
  modulo: FileText,
  approvazione: UserCheck,
  condizione: Split,
  scadenza: Clock,
  notifica: Bell,
  lettera: FileSignature,
  gestionale: Database,
  webhook: Send,
  azione: Zap,
  riassegnato: ArrowRightLeft,
  escalation: TrendingUp,
};

export function KindIcon({ kind, size = "md" }: { kind: IconKind; size?: "sm" | "md" }) {
  const Icon = KIND_ICON[kind];
  const color = kind === "avvio" ? "#10b981" : kind === "riassegnato" || kind === "escalation" ? "#64748b" : kindInfo(kind).color;
  const box = size === "sm" ? "h-6 w-6" : "h-7 w-7";
  return (
    <span className={`grid ${box} shrink-0 place-items-center rounded-lg`} style={{ background: `${color}1f`, color }}>
      <Icon className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} strokeWidth={2.2} />
    </span>
  );
}

const DEF_STYLE: Record<WfStatus, [string, string]> = {
  bozza: ["Bozza", "bg-brand-soft text-brand"],
  pubblicato: ["Attivo", "bg-emerald-50 text-emerald-700"],
  archiviato: ["Archiviato", "bg-[#f1f2f4] text-faint"],
};
/** Status of a workflow; an active one also shows its draft, or that it waits for approval. */
export function DefStatusPill({ def }: { def: Pick<WorkflowDef, "status" | "draft" | "review"> }) {
  const pills = [
    ...(def.review && def.status === "bozza" ? [] : [DEF_STYLE[def.status]]),
    ...(def.status === "archiviato" ? [] : def.review ? [["In approvazione", "bg-amber-50 text-amber-800"]] : def.draft ? [DEF_STYLE.bozza] : []),
  ];
  return (
    <span className="inline-flex gap-1">
      {pills.map(([label, cls]) => (
        <span key={label} className={`inline-flex whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-bold ${cls}`}>
          {tr(label)}
        </span>
      ))}
    </span>
  );
}

const RUN_STYLE: Record<RunStatus, string> = {
  in_corso: "bg-brand-soft text-brand",
  completato: "bg-emerald-50 text-emerald-700",
  respinto: "bg-red-50 text-red-700",
  annullato: "bg-[#f1f2f4] text-faint",
};
export function RunStatusPill({ status }: { status: RunStatus }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-bold ${RUN_STYLE[status]}`}>{tr(RUN_STATUSES.find((s) => s.value === status)?.label)}</span>;
}

export const fmtDate = (d?: string) => (d ? new Date(d).toLocaleDateString(localeTag(), { day: "2-digit", month: "short", year: "numeric" }) : "—");

/** One line under a block's title: who does it, or what it does. */
export function stepSubtitle(s: WfStep, fieldLabel: (id?: string) => string, personName: (id?: string) => string, actionLabel: (module: string, action: string) => string = (_m, a) => a): string {
  const who = (role: Parameters<typeof roleLabel>[0], userId?: string, also?: Parameters<typeof roleLabel>[0][]) =>
    [role, ...(also ?? [])].map((r) => (r === "utente" ? personName(userId) : tr(roleLabel(r)))).join(" + ");
  const due = (d?: number) => (d ? ` · ${tr("entro {0} giorni", [d])}` : "");
  switch (s.kind) {
    case "modulo":
      return `${tr("Lo compila")}: ${who(s.role, s.userId, s.also)}${due(s.dueDays)}`;
    case "approvazione":
      return `${who(s.role, s.userId, s.also)}${s.consensus === "tutti" && s.also?.length ? ` · ${tr("approvano tutti")}` : ""}${due(s.dueDays)}`;
    case "condizione": {
      const n = 1 + (s.rules?.length ?? 0);
      return s.field ? `${fieldLabel(s.field)}${n > 1 ? ` ${tr(s.match === "una" ? "o altre {0}" : "e altre {0}", [n - 1])}` : ""}` : tr("Scegli il campo");
    }
    case "scadenza":
      return s.mode === "data" ? tr("Fino a: {0}", [fieldLabel(s.field)]) : tr("{0} giorni", [s.days ?? 0]);
    case "notifica":
      return `${tr("Email a")}: ${s.to.map((r) => who(r, s.userId)).join(", ") || "—"}`;
    case "lettera":
    case "gestionale":
      return `${who(s.role, s.userId, s.also)}${due(s.dueDays)}`;
    case "webhook":
      return s.url.replace(/^https:\/\//, "") || tr("Indica l'indirizzo");
    case "azione":
      return s.action ? actionLabel(s.module, s.action) : tr("Scegli l'azione");
  }
}
