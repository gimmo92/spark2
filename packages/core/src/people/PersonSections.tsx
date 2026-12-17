"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useData } from "../data/DataProvider";
import { useCore, useSparkConfig } from "../shell/SparkProvider";
import { useAccess } from "../access/useAccess";
import { tr } from "../i18n/i18n";
import type { User } from "./data";
import type { PersonItem, PersonSection } from "./personData";

const TONE: Record<NonNullable<PersonItem["tone"]>, string> = {
  green: "text-emerald-600",
  amber: "text-amber-600",
  red: "text-red-600",
  grey: "text-muted",
};

/**
 * The modules' sections of a person's page (`SparkModule.person`), from the records the viewer may read.
 * `only` keeps some modules (ids); `columns` 1 for narrow places (side panels).
 */
export function PersonSections({ user, only, columns = 2, empty }: { user: User; only?: string[]; columns?: 1 | 2; empty?: React.ReactNode }) {
  const { modules } = useSparkConfig();
  const { data } = useData();
  const { users, hydrated } = useCore();
  const [sections, setSections] = useState<PersonSection[] | null>(null);
  const { allowed } = useAccess();
  // personal and organisational data are always shown; the rest only with the module's permission on this person
  const plugins = modules.filter((m) => m.person && (!only || only.includes(m.id)) && allowed(m.person.permission, user));

  useEffect(() => {
    if (!hydrated) return;
    let live = true;
    const today = new Date().toISOString().slice(0, 10);
    void Promise.allSettled(plugins.map(async (m) => m.person!.sections({ data, users, today, user, options: m.options }))).then((all) => {
      if (live) setSections(all.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).filter((s) => s.items.length));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `plugins` is derived from modules + permissions
  }, [plugins.map((m) => m.id).join(","), data, users, user, hydrated]);

  if (!plugins.length) return empty ?? null;
  if (!sections) return hydrated ? <div className="card h-28 animate-pulse" /> : null;
  if (!sections.length) return empty ?? null;
  return (
    <div className={`grid gap-4 ${columns === 2 ? "md:grid-cols-2" : ""}`}>
      {sections.map((s) => (
        <section key={s.id} className="card min-w-0 p-5">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="flex-1 text-[12px] font-bold uppercase tracking-wide text-muted">{s.title}</h2>
            {s.href && (
              <Link href={s.href} className="text-[12px] font-semibold text-brand hover:underline">
                {tr("Vedi tutto")} →
              </Link>
            )}
          </div>
          <ul className="divide-y divide-line">
            {s.items.map((it, i) => (
              <li key={i} className="py-2">
                <Row item={it} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Row({ item }: { item: PersonItem }) {
  const label = item.href ? (
    <Link href={item.href} className="font-semibold hover:text-brand">
      {item.label}
    </Link>
  ) : (
    <span className="font-semibold">{item.label}</span>
  );
  return (
    <>
      <div className="flex items-baseline gap-3 text-[13px]">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {item.value && <span className={`shrink-0 font-semibold tabular-nums ${item.tone ? TONE[item.tone] : ""}`}>{item.value}</span>}
      </div>
      {item.sub && <p className="truncate text-[11.5px] text-muted">{item.sub}</p>}
      {item.bar != null && (
        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-[#e8ecf2]">
          <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(0, Math.min(100, item.bar))}%` }} />
        </span>
      )}
    </>
  );
}
