import config from "@/spark.config";
import { createLetterSendRoute } from "@spark/core/routes/letterSend";

// Scheda view → Invia lettera: emails a letter generated in the browser to the person
export const { POST } = createLetterSendRoute(config);
