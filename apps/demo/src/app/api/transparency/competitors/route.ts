import config from "@/spark.config";
import { createCompetitorAdsRoute } from "@spark/transparency/routes/competitors";

// Google Jobs requests, the review and, when few, a web search: up to a couple of minutes
export const maxDuration = 300;

export const { POST } = createCompetitorAdsRoute(config);
