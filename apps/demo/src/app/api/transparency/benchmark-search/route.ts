import config from "@/spark.config";
import { createBenchmarkSearchRoute } from "@spark/transparency/routes/benchmarkSearch";

export const maxDuration = 120;

export const { GET, POST } = createBenchmarkSearchRoute(config);
