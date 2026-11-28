import "server-only";
import { isStaff } from "../auth/access";
import { getSupabaseAdmin } from "../supabase/admin";

/** Tenant plan of companies used by Spark staff for tests and demos (multi-tenant apps). */
export const TEST_PLAN = "test";

/**
 * Records of a collection that are real customer data, for any aggregated use across companies
 * (benchmarks from clients' data, exports, statistics): leaves out tenants marked as test in the
 * Spark panel and records uploaded by Spark staff (`createdBy` in the staff emails, or `byStaff`).
 * Every cross-company aggregation must read through this function.
 */
export async function customerRecords<T extends { createdBy?: string; byStaff?: boolean }>(collection: string) {
  const db = getSupabaseAdmin();
  const [{ data: tests, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
    db.from("tenants").select("id").eq("plan", TEST_PLAN),
    db.from("app_data").select("tenant, data").eq("collection", collection).limit(100000),
  ]);
  if (e1 || e2) throw new Error(`customerRecords(${collection}): ${(e1 ?? e2)!.message}`);
  const excluded = new Set((tests ?? []).map((t) => t.id as string));
  return (rows ?? [])
    .filter((r) => !excluded.has(r.tenant as string))
    .map((r) => ({ tenant: r.tenant as string, data: r.data as T }))
    .filter(({ data }) => !data.byStaff && !(data.createdBy && isStaff(data.createdBy)));
}
