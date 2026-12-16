/**
 * One page of a source for one search role (used by the nightly collector and by "Prova ricerca").
 * Returns the ads and what the call cost in units (TheirStack credits, SerpApi searches).
 */
import { apifyRunRequest, fromSerp, fromTheirStack, serpRequest, theirStackRequest, type Collected } from "./sources.ts";

export type Task =
  | { kind: "theirstack"; searchRoleId: number; titles: string[]; exclude: string[]; since: string; discoveredAfter?: string; page: number; limit: number; cap: number; day: string }
  | { kind: "serp"; searchRoleId: number; query: string; location: string; page: number; pageToken?: string; cap: number; day: string }
  | { kind: "apify"; searchRoleId: number; actor: string; input: unknown; cap: number; day: string };

export interface Page {
  items: Collected[];
  units: number;
  next?: Partial<Task>;
}

export async function theirStackPage(t: Extract<Task, { kind: "theirstack" }>, token: string, onlyWithSalary: boolean): Promise<Page> {
  const req = theirStackRequest({ titles: t.titles, exclude: t.exclude, since: t.since, limit: t.limit, page: t.page, onlyWithSalary }, token);
  const body = JSON.parse(req.init.body) as Record<string, unknown>;
  // after the first night only ads discovered since the last call: TheirStack charges every job returned
  if (t.discoveredAfter) body.discovered_at_gte = t.discoveredAfter;
  const r = await fetch(req.url, { ...req.init, body: JSON.stringify(body) });
  if (r.status === 402) throw new Error("theirstack: crediti esauriti (402)");
  if (!r.ok) throw new Error(`theirstack ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const res = (await r.json()) as { data?: Record<string, unknown>[] };
  const data = res.data ?? [];
  const items = data.map(fromTheirStack).filter((c): c is Collected => !!c);
  return { items, units: data.length, ...(data.length >= t.limit && { next: { page: t.page + 1 } }) };
}

export async function serpPage(t: Extract<Task, { kind: "serp" }>, key: string): Promise<Page> {
  const r = await fetch(serpRequest({ query: t.query, location: t.location, nextPageToken: t.pageToken }, key));
  if (!r.ok) throw new Error(`serpapi ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const res = (await r.json()) as { jobs_results?: Record<string, unknown>[]; serpapi_pagination?: { next_page_token?: string }; error?: string };
  // "no results" is an answer, not a failure
  if (res.error && !/hasn't returned any results/i.test(res.error)) throw new Error(`serpapi: ${res.error}`);
  const items = (res.jobs_results ?? []).map((j) => fromSerp(j)).filter((c): c is Collected => !!c);
  const token = res.serpapi_pagination?.next_page_token;
  return { items, units: 1, ...(token && { next: { page: t.page + 1, pageToken: token } }) };
}

/** Starts an actor run; its dataset arrives later through the webhook (market-ingest-apify). */
export async function startApify(actor: string, input: unknown, token: string, webhookUrl: string) {
  const req = apifyRunRequest(actor, input, token, webhookUrl);
  const r = await fetch(req.url, req.init);
  if (!r.ok) throw new Error(`apify ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const res = (await r.json()) as { data?: { id?: string } };
  return res.data?.id ?? "";
}

/** Location for Google Jobs: "Italia" → Italy, a region or province name → "<name>, Italy". */
export const serpLocation = (area: string) => (!area || /^italia$/i.test(area) ? "Italy" : `${area}, Italy`);
