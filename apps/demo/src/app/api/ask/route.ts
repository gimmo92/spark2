import config from "@/spark.config";
import { createAskRoute } from "@spark/core/routes/ask";

export const maxDuration = 60;

// Ask my data (dashboard): the question becomes a query, run in the browser
export const { POST } = createAskRoute(config);
