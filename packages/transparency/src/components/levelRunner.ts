"use client";

import { useCallback, useSyncExternalStore } from "react";
import { companyContext, sizeOf, useCore, useData, useOrg } from "@spark/core";
import { estimateLevel, orgContext, type LevelInput, type RoleLevelDoc } from "../lib/leveling";
import type { Employee } from "../lib/models/Employee";
import { personPay } from "../lib/analysis/RgaComponents";
import { SALARY_METRICS } from "../lib/models/constants";
import { roleId, rolesOf } from "../lib/roleWeights";
import { useRoleLevels } from "../store";

/** Whether a proposal is running (shared by every screen, survives page changes). */
let running = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const median = (v: number[]) => {
  if (!v.length) return undefined;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length / 2;
  return s.length % 2 ? s[Math.floor(m)]! : (s[m - 1]! + s[m]!) / 2;
};

export type LevelRow = ReturnType<typeof rolesOf>[number] & LevelInput;

/**
 * Family + standard level of the roles: the saved ones, else a rough estimate (no AI); `propose` asks
 * the leveling route for the roles given (default: those not saved yet) and saves the answers as
 * proposals ("Proposta AI"), never over a confirmed or hand-set level.
 */
export function useLeveling() {
  const { levels, upsert } = useRoleLevels();
  const { users } = useCore();
  const org = useOrg();
  const email = useData().viewer?.email;
  const busy = useSyncExternalStore(subscribe, () => running, () => false);

  /** The context of each role sent to the proposal (no names; pay as the role's median, rounded). */
  const inputs = useCallback(
    (people: Employee[]): LevelRow[] => {
      const size = org.profile.size ?? (org.profile.employees ? sizeOf(org.profile.employees) : people.length ? sizeOf(people.length) : undefined);
      return rolesOf(people).map((r) => {
        const pay = median(r.people.map((p) => personPay(p, SALARY_METRICS.base)).filter((x): x is number => x != null && x > 0));
        return { ...r, ...orgContext(r.role, users), ...(pay && { pay: Math.round(pay / 1000) * 1000 }), ...(size && { companySize: size }) };
      });
    },
    [users, org.profile],
  );

  const propose = useCallback(
    async (people: Employee[], only?: string[]): Promise<{ ok: true; count: number } | { ok: false; error: string }> => {
      if (running) return { ok: true, count: 0 };
      const todo = inputs(people).filter((r) => (only ? only.includes(r.role) : !levels.get(r.role)));
      if (!todo.length) return { ok: true, count: 0 };
      running = true;
      emit();
      try {
        const company = Object.keys(org.profile).length ? companyContext(org.sector, org.profile) : undefined;
        const res = await fetch("/api/transparency/leveling", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            company,
            roles: todo.map(({ role, n, level, ccnl, qualification, description, directReports, indirectReports, managerRole, orgDepth, pay, companySize }) => ({
              role, n, level, ccnl, qualification, description, directReports, indirectReports, managerRole, orgDepth, pay, companySize,
            })),
          }),
        }).catch(() => null);
        const body = (await res?.json().catch(() => ({}))) as { roles?: { role: string; family: string; level: string; confidence: RoleLevelDoc["confidence"]; reason: string }[]; error?: string };
        if (!res?.ok || !body.roles) return { ok: false, error: body?.error ?? "ai" };
        const now = new Date().toISOString();
        // a confirmed or hand-set level is never replaced by a proposal
        const fresh = body.roles.filter((x) => {
          const d = levels.get(x.role);
          return !d || (!d.confirmed && d.source === "ai");
        });
        upsert(fresh.map((x) => ({ id: roleId(x.role), role: x.role, family: x.family, level: x.level, confidence: x.confidence, reason: x.reason, source: "ai", confirmed: false, updatedAt: now, updatedBy: email })));
        return { ok: true, count: fresh.length };
      } finally {
        running = false;
        emit();
      }
    },
    [inputs, levels, upsert, org.profile, org.sector, email],
  );

  /** Saved level of a role, else the rough estimate. */
  const levelOf = useCallback(
    (r: Pick<LevelInput, "role" | "level" | "qualification" | "directReports" | "indirectReports">) => {
      const d = levels.get(r.role);
      return d ? { family: d.family, level: d.level, doc: d } : { ...estimateLevel(r), doc: undefined };
    },
    [levels],
  );

  return { levels, upsert, propose, busy, inputs, levelOf };
}
