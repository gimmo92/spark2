/** E-mails of the engine (SendGrid, like the rest of Spark): failures and the Monday summary. */
import { env } from "./http.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function sendMail(subject: string, lines: string[]) {
  const key = env("SENDGRID_API_KEY");
  const to = env("MARKET_ALERT_EMAIL");
  if (!key || !to) throw new Error("SENDGRID_API_KEY / MARKET_ALERT_EMAIL missing");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${lines
    .map((l) => (l.startsWith("## ") ? `<h3 style="margin:18px 0 6px;font-size:15px">${esc(l.slice(3))}</h3>` : `<div>${esc(l) || "&nbsp;"}</div>`))
    .join("")}</div>`;
  const r = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      personalizations: [{ to: to.split(",").map((email) => ({ email: email.trim() })) }],
      from: { email: env("SENDGRID_FROM") || "noreply@tryspark.co", name: "Spark · Mercato" },
      subject,
      content: [{ type: "text/plain", value: lines.map((l) => l.replace(/^## /, "\n")).join("\n") }, { type: "text/html", value: html }],
    }),
  });
  if (!r.ok) throw new Error(`sendgrid ${r.status}: ${(await r.text()).slice(0, 200)}`);
}
