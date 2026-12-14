/**
 * Org chart (La mia azienda → Organigramma): the reporting lines of `User.managerId` as a tree.
 * Pure helpers, shared by the page and its tests.
 */
import type { User } from "./data";

export interface OrgNode {
  user: User;
  children: OrgNode[];
  /** People below, at any depth. */
  size: number;
  depth: number;
}

const collator = new Intl.Collator("it", { sensitivity: "base" });
const byName = (a: User, b: User) => collator.compare(`${a.lastName} ${a.firstName}`, `${b.lastName} ${b.firstName}`);

/**
 * Builds the tree of the given people. Roots: people whose manager is missing, not in the list, or part
 * of a reporting loop (a loop is cut at the person sorted first). Managers first, then by name.
 */
export function buildOrgTree(people: User[]): OrgNode[] {
  const ids = new Set(people.map((u) => u.id));
  const byId = new Map(people.map((u) => [u.id, u]));
  // people in a reporting loop (A → B → A): cut at the first by name, so everybody is shown once
  const loopRoots = new Set<string>();
  for (const u of people) {
    const seen = new Set<string>([u.id]);
    let m = u.managerId;
    while (m && byId.has(m)) {
      if (seen.has(m)) {
        if (m === u.id) {
          const loop = [...seen].map((id) => byId.get(id)!).sort(byName);
          loopRoots.add(loop[0].id);
        }
        break;
      }
      seen.add(m);
      m = byId.get(m)!.managerId;
    }
  }
  const parentOf = (u: User) => (u.managerId && ids.has(u.managerId) && u.managerId !== u.id && !loopRoots.has(u.id) ? u.managerId : undefined);
  const kids = new Map<string, User[]>();
  const roots: User[] = [];
  for (const u of people) {
    const p = parentOf(u);
    if (p) kids.set(p, [...(kids.get(p) ?? []), u]);
    else roots.push(u);
  }
  const make = (u: User, depth: number): OrgNode => {
    const children = (kids.get(u.id) ?? [])
      .map((c) => make(c, depth + 1))
      .sort((a, b) => Number(b.children.length > 0) - Number(a.children.length > 0) || byName(a.user, b.user));
    return { user: u, children, depth, size: children.reduce((n, c) => n + 1 + c.size, 0) };
  };
  return roots.map((u) => make(u, 0)).sort((a, b) => b.size - a.size || byName(a.user, b.user));
}

/** Number of levels of the tree (1 = nobody reports to anybody). */
export const orgDepth = (nodes: OrgNode[]): number => (nodes.length ? 1 + Math.max(...nodes.map((n) => orgDepth(n.children))) : 0);

/** Every node, depth first. */
export const flatten = (nodes: OrgNode[]): OrgNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);

/** Ids from the root down to the person (included), or [] when not in the tree. */
export function pathTo(nodes: OrgNode[], id: string): string[] {
  for (const n of nodes) {
    if (n.user.id === id) return [id];
    const sub = pathTo(n.children, id);
    if (sub.length) return [n.user.id, ...sub];
  }
  return [];
}

/** Would making `managerId` the manager of `userId` create a loop (the manager reports to the person)? */
export function createsLoop(users: Pick<User, "id" | "managerId">[], userId: string, managerId: string): boolean {
  if (userId === managerId) return true;
  const byId = new Map(users.map((u) => [u.id, u]));
  const seen = new Set<string>();
  let m: string | undefined = managerId;
  while (m && !seen.has(m)) {
    if (m === userId) return true;
    seen.add(m);
    m = byId.get(m)?.managerId;
  }
  return false;
}

/** Managers (people with at least one direct report) and their average number of direct reports. */
export function spanOfControl(nodes: OrgNode[]) {
  const managers = flatten(nodes).filter((n) => n.children.length);
  const reports = managers.reduce((s, n) => s + n.children.length, 0);
  return { managers: managers.length, average: managers.length ? reports / managers.length : 0 };
}
