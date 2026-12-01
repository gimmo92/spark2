/**
 * Spark staff: view the app as one of the company's users (`userId`), or stop (`null`). The whole app
 * reloads on `next`, because data and permissions are loaded once per page load.
 */
export async function impersonate(userId: string | null, next = "/") {
  const r = await fetch("/api/spark", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ impersonate: userId }) });
  if (r.ok) window.location.assign(next);
  return r.ok;
}
