import type { Metadata } from "next";
import { MyProfile, MyWorkflowInbox } from "@spark/core";
import { MyAppraisalTasks } from "@spark/appraisal";
import { MyClimateTasks } from "@spark/climate";

export const metadata: Metadata = { title: "Profilo · Spark" };

export default function ProfiloPage() {
  return (
    <MyProfile>
      <MyAppraisalTasks />
      <MyClimateTasks />
      <MyWorkflowInbox />
    </MyProfile>
  );
}
