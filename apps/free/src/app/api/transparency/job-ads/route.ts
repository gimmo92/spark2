import config from "@/spark.config";
import { createJobAdsRoute } from "@spark/transparency/routes/jobAds";

// a web search of job ads (several searches and page reads) can take a minute or two
export const maxDuration = 300;

export const { POST } = createJobAdsRoute(config);
