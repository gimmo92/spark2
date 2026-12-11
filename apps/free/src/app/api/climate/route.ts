import config from "@/spark.config";
import { createClimateRoute } from "@spark/climate/routes/climate";

export const { GET, POST } = createClimateRoute(config);
