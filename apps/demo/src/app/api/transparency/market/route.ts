import config from "@/spark.config";
import { createMarketRoute } from "@spark/transparency/routes/market";

export const { POST } = createMarketRoute(config);
