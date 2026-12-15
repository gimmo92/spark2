/**
 * History of employee data (collection `userHistory`, owner 2026-12-15): every change to a user record saved
 * through /api/data is written by the server as one entry (who, when, field → before / after), so the data of
 * a person, or of the whole organisation, can be seen as it was on a past date (`stateAt`). Entries are
 * written only by the server: nobody can edit or delete them from the app.
 */
import type { User } from "./data";

export const USER_HISTORY = "userHistory";

export interface FieldChange {
  from: string | number | null;
  to: string | number | null;
}

export interface UserHistoryEntry {
  id: string;
  userId: string;
  /** ISO date-time of the change. */
  at: string;
  /** Email of who saved it. */
  by: string;
  /** The record was created with these values. */
  created?: boolean;
  /** Field → before / after; client fields as `extra.<key>`. */
  changes: Record<string, FieldChange>;
}

/** Fields kept in the history (names, email, level, manager, team, company, role, status + client fields). */
export const HISTORY_FIELDS = ["firstName", "lastName", "email", "level", "managerId", "team", "company", "role", "status"] as const;

/** Labels of the fields (Italian, translated where shown). */
export const HISTORY_LABELS: Record<string, string> = {
  firstName: "Nome",
  lastName: "Cognome",
  email: "Email",
  level: "Livello di accesso",
  managerId: "Responsabile",
  team: "Team",
  company: "Società",
  role: "Ruolo",
  status: "Stato",
};

type Value = string | number | null;
const norm = (v: unknown): Value => (v === undefined || v === null || v === "" ? null : typeof v === "number" ? v : String(v));

function fields(u: Partial<User> | undefined): Record<string, Value> {
  const out: Record<string, Value> = {};
  if (!u) return out;
  for (const f of HISTORY_FIELDS) out[f] = norm(u[f]);
  for (const [k, v] of Object.entries(u.extra ?? {})) out[`extra.${k}`] = norm(v);
  return out;
}

/** What changed between two versions of a user record (null: nothing). */
export function userChanges(before: Partial<User> | undefined, after: Partial<User>): Record<string, FieldChange> | null {
  const a = fields(before);
  const b = fields(after);
  const out: Record<string, FieldChange> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const from = a[k] ?? null;
    const to = b[k] ?? null;
    if (from !== to && !(from === null && to === null)) out[k] = { from, to };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The person as they were at the end of `date` (yyyy-mm-dd): the changes made later are undone, newest first.
 * Undefined when the record didn't exist yet (created later).
 */
export function stateAt(user: User, entries: UserHistoryEntry[], date: string): User | undefined {
  const later = entries.filter((e) => e.userId === user.id && e.at.slice(0, 10) > date).sort((a, b) => b.at.localeCompare(a.at));
  if (later.some((e) => e.created)) return undefined;
  const u: User = { ...user, extra: user.extra ? { ...user.extra } : undefined };
  for (const e of later)
    for (const [k, c] of Object.entries(e.changes)) {
      if (k.startsWith("extra.")) {
        const key = k.slice(6);
        u.extra = { ...(u.extra ?? {}) };
        if (c.from === null) delete u.extra[key];
        else u.extra[key] = c.from;
      } else (u as unknown as Record<string, Value | undefined>)[k] = c.from ?? (k === "managerId" ? undefined : "");
    }
  return u;
}

/** The organisation at the end of `date`: everybody as they were then (people created later left out). */
export const usersAt = (users: User[], entries: UserHistoryEntry[], date: string) =>
  users.map((u) => stateAt(u, entries, date)).filter((u): u is User => !!u);
