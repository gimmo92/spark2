import "server-only";
import { cookies } from "next/headers";

/**
 * Spark staff viewing the app as one of its users (Pannello Spark → Utenti, or a user's page):
 * httpOnly cookie `<tenant>|<user id>` ("" tenant in single-tenant apps), honoured only for staff and
 * only in that tenant. While it is set the server resolves permissions as that user and refuses writes.
 */
export const IMPERSONATE_COOKIE = "spark_as";

/** The user id staff are viewing the app as, in this tenant, if any. */
export async function impersonatedUser(tenant: string | undefined): Promise<string | undefined> {
  const value = (await cookies()).get(IMPERSONATE_COOKIE)?.value ?? "";
  const i = value.indexOf("|");
  if (i < 0 || value.slice(0, i) !== (tenant ?? "")) return undefined;
  return value.slice(i + 1) || undefined;
}
