import config from "@/spark.config";
import { createBenchmarkSearchRoute } from "@spark/transparency/routes/benchmarkSearch";

export const maxDuration = 300;

// free plan: 5 role searches per company (Benchmarks → Cerca un ruolo); the companies created before
// the change keep their 10 (owner, 2026-12-11)
export const { GET, POST, PATCH } = createBenchmarkSearchRoute(config, { credits: 5, creditsBefore: { date: "2026-12-11T11:51:00Z", credits: 10 }, examples: true });
