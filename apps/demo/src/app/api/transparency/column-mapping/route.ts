import config from "@/spark.config";
import { createColumnMappingRoute } from "@spark/transparency/routes/columnMapping";

export const { POST } = createColumnMappingRoute(config);
