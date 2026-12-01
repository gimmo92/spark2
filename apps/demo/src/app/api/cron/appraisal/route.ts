import { createAppraisalCronRoute } from "@spark/appraisal/routes/cron";

// daily (apps/demo/vercel.json): appraisal start emails and reminders
export const { GET } = createAppraisalCronRoute();
export const maxDuration = 300;
