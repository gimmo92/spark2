import config from "@/spark.config";
import { createWorkflowCronRoute } from "@spark/core/routes/workflow";

// daily (add it to the app's vercel.json crons when the module is on): waits that are due move on, reminders for late tasks
export const { GET } = createWorkflowCronRoute(config);
export const maxDuration = 300;
