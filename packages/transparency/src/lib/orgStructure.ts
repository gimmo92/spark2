/**
 * Dashboard → Assetto organizzativo: figures of the organisation from the reporting lines (`User.managerId`),
 * the job titles (`User.role`), the job grading (saved weightings, else the keyword estimate) and the role
 * profiles (job descriptions). Pure, tested in orgStructure.test.ts.
 */
import { buildOrgTree, flatten, orgDepth, spanOfControl, type OrgNode, type User } from "@spark/core";

/** Spelling of a job title that doesn't change the job: case, accents, punctuation, seniority, gender endings. */
export function roleKey(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(junior|senior|jr|sr|lead|head of)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean)
    // addetto / addetta, responsabile / responsabili…: the stem is enough
    .map((w) => (w.length > 5 ? w.replace(/[aeio]$/, "") : w))
    .sort()
    .join(" ");
}

export interface RoleGroup {
  key: string;
  /** The spellings used, most common first. */
  titles: string[];
  people: number;
}

/** Job titles grouped by `roleKey`: a group with more than one spelling is the same role written differently. */
export function roleGroups(people: Pick<User, "role">[]): RoleGroup[] {
  const map = new Map<string, Map<string, number>>();
  for (const p of people) {
    const t = p.role.trim();
    if (!t) continue;
    const k = roleKey(t);
    const m = map.get(k) ?? new Map<string, number>();
    m.set(t, (m.get(t) ?? 0) + 1);
    map.set(k, m);
  }
  return [...map].map(([key, m]) => ({
    key,
    titles: [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "it")).map(([t]) => t),
    people: [...m.values()].reduce((s, n) => s + n, 0),
  }));
}

export interface FunctionRow {
  /** The first-level manager. */
  head: User;
  /** Name of the function: the head's team, else their role. */
  name: string;
  /** People in the function, head included. */
  people: number;
  roles: number;
  /** Average direct reports of the managers in the function (null without managers). */
  span: number | null;
  /** Share of people (0-100) whose role has a job description. */
  jdCoverage: number;
}

export interface OrgStructure {
  employees: number;
  roles: number;
  titles: number;
  levels: number;
  span: number;
  managers: number;
  /** Top of the organisation (the biggest root) and the functions below it. */
  top?: User;
  functions: FunctionRow[];
  /** Roles (distinct titles) with a saved weighting / with a job description, over all roles. */
  weighted: number;
  described: number;
  /** People whose role has a job description (0-100). */
  jdCoverage: number;
  rolesWithoutJd: string[];
  rolesNotWeighted: string[];
  /** Same role written differently (more than one title). */
  duplicates: RoleGroup[];
  /** Managers with more than `wideSpan` direct reports. */
  wide: { user: User; reports: number }[];
  /** People per job-grading band (index = band). */
  bands: number[];
}

export const WIDE_SPAN = 10;

export function orgStructure(
  people: User[],
  o: {
    /** Role title has a saved weighting. */
    weighted: (role: string) => boolean;
    /** Role title has a job description. */
    described: (role: string) => boolean;
    /** Job-grading band of a role title (0-based), undefined when unknown. */
    bandOf: (role: string) => number | undefined;
    bandCount: number;
  },
): OrgStructure {
  const tree = buildOrgTree(people);
  const titles = [...new Set(people.map((p) => p.role.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
  const groups = roleGroups(people);
  const top = tree[0];
  const hasJd = (u: User) => !!u.role.trim() && o.described(u.role.trim());
  const share = (n: number, of: number) => (of ? (n / of) * 100 : 0);
  const functions: FunctionRow[] = (top?.children ?? [])
    .map((n: OrgNode) => {
      const all = [n, ...flatten(n.children)];
      const users = all.map((x) => x.user);
      const s = spanOfControl([n]);
      return {
        head: n.user,
        name: n.user.team?.trim() || n.user.role.trim() || "—",
        people: all.length,
        roles: new Set(users.map((u) => u.role.trim()).filter(Boolean)).size,
        span: s.managers ? s.average : null,
        jdCoverage: share(users.filter(hasJd).length, users.length),
      };
    })
    .sort((a, b) => b.people - a.people || a.name.localeCompare(b.name, "it"));
  const bands = Array.from({ length: o.bandCount }, () => 0);
  for (const p of people) {
    const b = p.role.trim() ? o.bandOf(p.role.trim()) : undefined;
    if (b != null && b >= 0 && b < o.bandCount) bands[b]++;
  }
  const span = spanOfControl(tree);
  return {
    employees: people.length,
    roles: groups.length,
    titles: titles.length,
    levels: orgDepth(tree),
    span: span.average,
    managers: span.managers,
    top: top?.user,
    functions,
    weighted: titles.filter(o.weighted).length,
    described: titles.filter(o.described).length,
    jdCoverage: share(people.filter(hasJd).length, people.length),
    rolesWithoutJd: titles.filter((t) => !o.described(t)),
    rolesNotWeighted: titles.filter((t) => !o.weighted(t)),
    duplicates: groups.filter((g) => g.titles.length > 1).sort((a, b) => b.people - a.people),
    wide: flatten(tree)
      .filter((n) => n.children.length > WIDE_SPAN)
      .map((n) => ({ user: n.user, reports: n.children.length }))
      .sort((a, b) => b.reports - a.reports),
    bands,
  };
}
