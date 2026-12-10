import config from "@/spark.config";
import { createWorkflowAssistantRoute } from "@spark/core/routes/workflowAssistant";

export const maxDuration = 300;

// workflow assistant (core module "workflow"): chat that edits a workflow in natural language
export const { GET, POST } = createWorkflowAssistantRoute(config);
