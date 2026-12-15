import config from "@/spark.config";
import { createLevelingRoute } from "@spark/transparency/routes/leveling";

// the proposal for a large company's roles runs several model calls in parallel
export const maxDuration = 300;

export const { POST } = createLevelingRoute(config);
