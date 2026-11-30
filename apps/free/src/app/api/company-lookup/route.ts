import config from "@/spark.config";
import { createCompanyLookupRoute } from "@spark/core/routes/companyLookup";

// reads the company's website (welcome wizard prefill)
export const maxDuration = 120;

export const { POST } = createCompanyLookupRoute(config);
