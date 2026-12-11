import { createTenantsRoute } from "@spark/core/routes/tenants";
import { ensureExampleBenchmarks } from "@spark/transparency/routes/exampleBenchmarks";

export const maxDuration = 120;

// a company created with its sector gets its example benchmarks at once
export const { GET, PATCH, POST, PUT } = createTenantsRoute({ onCreated: ensureExampleBenchmarks });
