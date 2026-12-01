"use client";

import Link from "next/link";
import { useState } from "react";
import { Users } from "lucide-react";
import { FilterMenu, tr } from "@spark/core";
import type { ReportDTO } from "../lib/report";
import { ReportFrame } from "./ReportFrame";
import { idx, sc } from "./ui";

/** Valutazioni → Skill matrix: people × behaviours, mean score of the reviewers (self excluded). */
export function SkillMatrix() {
  return <ReportFrame view="skill-matrix">{(r) => <Matrix r={r} />}</ReportFrame>;
}

function Matrix({ r }: { r: ReportDTO }) {
  const [team, setTeam] = useState("");
  const max = r.appraisal.scale.length;
  const teams = [...new Set(r.people.map((p) => p.team).filter(Boolean))].sort();
  const people = r.people.filter((p) => !team || p.team === team).sort((a, b) => (b.result.final ?? -1) - (a.result.final ?? -1));
  const bs = r.appraisal.behaviours;
  // sequential, one hue: light = low, dark = high
  const shade = (v?: number) => {
    if (v == null) return { background: "transparent", color: "#a3abba" };
    const t = (v - 1) / (max - 1);
    return { background: `rgba(22,115,230,${0.08 + t * 0.72})`, color: t > 0.55 ? "#fff" : "#1f2a3c" };
  };
  const colMean = (id: string) => {
    const xs = people.map((p) => p.result.behaviours[id]?.mean).filter((x): x is number => x != null);
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined;
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {teams.length > 1 && (
          <FilterMenu icon={<Users className="h-3.5 w-3.5 text-[#7d8698]" />} label={tr("Team")} activeLabel={tr("Team")} value={team} onChange={setTeam} options={teams.map((t) => ({ value: t, label: t }))} />
        )}
        <span className="ml-auto inline-flex items-center gap-2 text-[11.5px] text-muted">
          1
          <span className="h-2.5 w-24 rounded-full" style={{ background: "linear-gradient(90deg, rgba(22,115,230,0.08), rgba(22,115,230,0.8))" }} />
          {max}
        </span>
      </div>
      <div className="card overflow-x-auto p-3">
        <table className="w-full min-w-[720px] border-separate border-spacing-[3px] text-[12.5px]">
          <thead>
            <tr className="text-[11px] font-bold text-muted">
              <th className="px-2 py-1 text-left uppercase tracking-wide">{tr("Persona")}</th>
              <th className="px-2 py-1 text-center uppercase tracking-wide">{tr("Indice")}</th>
              {bs.map((b) => (
                <th key={b.id} className="max-w-[110px] px-2 py-1 text-center font-semibold">
                  {b.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap px-2 py-1">
                  <Link href={`/valutazioni/report?id=${r.appraisal.id}&persona=${p.id}`} className="font-semibold hover:text-brand">
                    {p.name}
                  </Link>
                  <span className="ml-1.5 text-[11px] text-muted">{p.team}</span>
                </td>
                <td className="px-2 py-1 text-center font-bold tabular-nums">{idx(p.result.final)}</td>
                {bs.map((b) => {
                  const v = p.result.behaviours[b.id]?.mean;
                  return (
                    <td key={b.id} className="rounded-md px-2 py-1.5 text-center font-semibold tabular-nums" style={shade(v)} title={`${p.name} · ${b.name}: ${sc(v)}`}>
                      {sc(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td className="px-2 py-1.5 text-[11px] font-bold uppercase text-muted">{tr("Media")}</td>
              <td />
              {bs.map((b) => (
                <td key={b.id} className="px-2 py-1.5 text-center font-bold tabular-nums text-muted">
                  {sc(colMean(b.id))}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
