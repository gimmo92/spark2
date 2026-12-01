import config from "@/spark.config";
import { createAppraisalNotifyRoute } from "@spark/appraisal/routes/notify";

export const { POST } = createAppraisalNotifyRoute(config);
