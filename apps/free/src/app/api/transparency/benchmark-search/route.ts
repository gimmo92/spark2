import config from "@/spark.config";
import { createBenchmarkSearchRoute } from "@spark/transparency/routes/benchmarkSearch";

export const maxDuration = 120;

// free plan: 10 role searches per company (Benchmarks → Cerca un ruolo)
export const { GET, POST, PATCH } = createBenchmarkSearchRoute(config, { credits: 10, examples: true });
