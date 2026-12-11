// @spark/core/server: server-only helpers for client apps' own API routes.
import "server-only";

export { requireUser } from "./auth/require";
export { loadViewer, type Viewer, type ViewerInfo } from "./auth/viewer";
export { getSupabaseAdmin, getSupabaseStateless, adminConfigured } from "./supabase/admin";
export { getSupabaseServer } from "./supabase/server";
export { sendInviteEmail, sendLoginCodeEmail, sendNotificationEmail, sendPasswordResetEmail, sendgridConfigured } from "./email/sendgrid";
export { adminEmails, hasSparkAccess, staffEmails } from "./auth/access";
export { proxy } from "./server/proxy";
export { requireCaller, type Caller, type CallerConfig } from "./server/caller";
export { TEST_PLAN, customerRecords } from "./server/customerData";
export { logActivity } from "./server/activity";
export { AI_MODEL, Anthropic, aiConfigured, claude, throttled } from "./server/ai";
