import type { NextRequest } from "next/server";

/** Base URL for links in emails: `APP_URL` when set (the app's public domain), else the request's origin. */
export function publicOrigin(request: NextRequest): string {
  const url = process.env.APP_URL?.trim().replace(/\/+$/, "");
  return url || request.nextUrl.origin;
}
