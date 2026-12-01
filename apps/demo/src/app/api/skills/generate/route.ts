import config from "@/spark.config";
import { createSkillsGenerateRoute } from "@spark/skills/routes/generate";

export const { POST } = createSkillsGenerateRoute(config);
export const maxDuration = 300;
