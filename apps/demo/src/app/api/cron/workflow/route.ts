import config from "@/spark.config";
import { createWorkflowCronRoute } from "@spark/core/routes/workflow";

// daily (apps/demo/vercel.json): waits that are due move on, reminders for late tasks
export const { GET } = createWorkflowCronRoute(config);
export const maxDuration = 300;
