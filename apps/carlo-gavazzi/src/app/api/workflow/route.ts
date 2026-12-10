import config from "@/spark.config";
import { createWorkflowRoute } from "@spark/core/routes/workflow";

// runs of the workflows (core module "workflow"): start, complete, reassign, cancel; GET = private values and attachments
export const { GET, POST } = createWorkflowRoute(config);
