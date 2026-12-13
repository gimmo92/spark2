import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireCaller, type CallerConfig } from "../caller";
import { logActivity } from "../activity";
import { sendLetterEmail, sendgridConfigured } from "../../email/sendgrid";
import { fullName } from "../../people/data";

/** Letterheads are ≤ 1.5 MB each: a letter stays well under Vercel's 4.5 MB request body. */
const MAX_PDF = 4 * 1024 * 1024;

const Body = z.object({
  userId: z.string().min(1).max(120),
  template: z.string().min(1).max(200),
  pdf: z.string().min(1),
});

/**
 * POST /api/letters/send `{ userId, template, pdf }` (permission "letters.manage"): emails a letter generated
 * in the browser (PDF, base64) to the person it is about, at the address of their user record. Nothing is stored.
 */
export function createLetterSendRoute(config: CallerConfig) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!(caller.isAdmin || caller.can(caller.person, "letters.manage"))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (caller.impersonating) return NextResponse.json({ error: "readonly" }, { status: 403 });
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "type" }, { status: 400 });
    const { userId, template, pdf } = parsed.data;
    if ((pdf.length * 3) / 4 > MAX_PDF) return NextResponse.json({ error: "size" }, { status: 400 });
    const user = caller.users.find((u) => u.id === userId);
    if (!user?.email) return NextResponse.json({ error: "user" }, { status: 404 });
    if (!sendgridConfigured()) return NextResponse.json({ error: "email_config" }, { status: 503 });
    const name = template.trim();
    try {
      await sendLetterEmail({
        to: user.email,
        name: fullName(user),
        subject: name,
        text: `Gentile ${user.firstName},\n\nin allegato trovi la lettera «${name}».\n\nCordiali saluti`,
        pdf,
        filename: `${name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "Lettera"}.pdf`,
      });
    } catch (e) {
      console.error("letter send", e);
      return NextResponse.json({ error: "send" }, { status: 502 });
    }
    logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "letter:send", detail: name });
    return NextResponse.json({ ok: true });
  }
  return { POST };
}
