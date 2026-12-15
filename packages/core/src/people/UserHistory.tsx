"use client";

import { useMemo, useState } from "react";
import { useCollection } from "../data/DataProvider";
import { useAccess } from "../access/useAccess";
import { useCore, useSparkConfig } from "../shell/SparkProvider";
import { inputCls } from "../ui/ui";
import { localeTag, tr } from "../i18n/i18n";
import { fullName, type User } from "./data";
import { HISTORY_LABELS, USER_HISTORY, stateAt, type FieldChange, type UserHistoryEntry } from "./history";

const SNAPSHOT_FIELDS = ["role", "team", "company", "managerId", "level", "status"] as const;

/** User page → Storico: every change saved to the person's data, and their data as it was on a date. */
export function UserHistory({ user }: { user: User }) {
  const [all] = useCollection<UserHistoryEntry>(USER_HISTORY);
  const { users } = useCore();
  const { levelName } = useAccess();
  const fields = useSparkConfig().userFields ?? [];
  const [date, setDate] = useState("");
  const entries = useMemo(() => all.filter((e) => e.userId === user.id).sort((a, b) => b.at.localeCompare(a.at)), [all, user.id]);

  const label = (k: string) => (k.startsWith("extra.") ? (fields.find((f) => f.key === k.slice(6))?.label ?? k.slice(6)) : tr(HISTORY_LABELS[k] ?? k));
  const value = (k: string, v: FieldChange["from"] | undefined) => {
    if (v === null || v === undefined || v === "") return "—";
    if (k === "managerId") {
      const m = users.find((x) => x.id === v);
      return m ? fullName(m) : tr("utente non più presente");
    }
    if (k === "level") return levelName(String(v));
    if (k === "status") return v === "attivo" ? tr("Attivo") : tr("Disattivato");
    return String(v);
  };
  const when = (iso: string) => new Date(iso).toLocaleString(localeTag(), { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const then = date ? stateAt(user, entries, date) : undefined;

  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="flex-1 text-[12px] font-bold uppercase tracking-wide text-muted">{tr("Storico")}</h2>
        <label className="flex items-center gap-2 text-[12px] text-muted">
          {tr("Dati al")}
          <input type="date" className={`${inputCls} !w-auto`} value={date} onChange={(e) => setDate(e.target.value)} max={new Date().toISOString().slice(0, 10)} />
        </label>
      </div>
      {date && (
        <div className="mb-4 rounded-lg bg-canvas px-3 py-2.5">
          {!then ? (
            <p className="text-[12.5px] text-muted">{tr("A quella data la persona non era ancora registrata.")}</p>
          ) : (
            <dl className="grid gap-x-6 gap-y-1.5 text-[12.5px] sm:grid-cols-3">
              {SNAPSHOT_FIELDS.map((k) => (
                <div key={k}>
                  <dt className="text-[11px] text-faint">{label(k)}</dt>
                  <dd className="font-semibold">{value(k, (then as unknown as Record<string, FieldChange["from"]>)[k])}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
      {!entries.length ? (
        <p className="text-[12.5px] text-muted">{tr("Nessuna modifica registrata.")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {entries.map((e) => (
            <li key={e.id} className="py-2">
              <p className="text-[11.5px] text-muted">
                {when(e.at)} · {e.by}
                {e.created && <> · {tr("creazione")}</>}
              </p>
              <ul className="mt-0.5 space-y-0.5 text-[12.5px]">
                {Object.entries(e.changes).map(([k, c]) => (
                  <li key={k}>
                    <span className="text-muted">{label(k)}:</span>{" "}
                    {e.created ? (
                      <b>{value(k, c.to)}</b>
                    ) : (
                      <>
                        {value(k, c.from)} → <b>{value(k, c.to)}</b>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
