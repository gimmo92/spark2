/**
 * Security headers for every Spark app (each next.config.ts: `headers: securityHeaders`).
 * - no embedding in other sites' pages (clickjacking): X-Frame-Options + CSP frame-ancestors
 * - HTTPS only (HSTS, 2 years), no MIME sniffing, referrer limited to the origin, no camera / mic / location
 * The CSP only sets directives that can't break the app (no script-src: Next.js inline scripts).
 */
const HEADERS = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

export async function securityHeaders() {
  return [{ source: "/:path*", headers: HEADERS }];
}
