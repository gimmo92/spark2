import config from "@/spark.config";
import { createWorkflowRoute } from "@spark/core/routes/workflow";

// runs of the workflows (core module "workflow"): start, complete a step, cancel
export const { POST } = createWorkflowRoute(config);
