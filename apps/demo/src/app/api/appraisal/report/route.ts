import config from "@/spark.config";
import { createAppraisalReportRoute } from "@spark/appraisal/routes/report";

export const { GET } = createAppraisalReportRoute(config);
