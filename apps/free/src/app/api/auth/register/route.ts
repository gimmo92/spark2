import { createRegisterRoute } from "@spark/core/routes/register";
import { LEGAL_VERSION } from "@/legal/documents";

export const { POST } = createRegisterRoute({ termsVersion: LEGAL_VERSION });
