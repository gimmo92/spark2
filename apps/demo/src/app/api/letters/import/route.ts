import config from "@/spark.config";
import { createLetterImportRoute } from "@spark/core/routes/letterImport";

export const maxDuration = 120;

// Gestione Lettere: an uploaded letter becomes a template
export const { POST } = createLetterImportRoute(config);
