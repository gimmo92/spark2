import { createTenantsRoute } from "@spark/core/routes/tenants";
import { ensureExampleBenchmarks } from "@spark/transparency/routes/exampleBenchmarks";

export const maxDuration = 300;

// a new company gets its example benchmarks at once (sector given, or read on its website)
export const { GET, PATCH, POST, PUT } = createTenantsRoute({ onCreated: ensureExampleBenchmarks });
