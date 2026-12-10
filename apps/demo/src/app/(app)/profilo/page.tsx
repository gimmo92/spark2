import type { Metadata } from "next";
import { MyProfile, MyWorkflowInbox } from "@spark/core";
import { MyWorkflowTasks } from "@spark/mbo";
import { MyAppraisalTasks } from "@spark/appraisal";

export const metadata: Metadata = { title: "Profilo · Spark" };

export default function ProfiloPage() {
  return (
    <MyProfile>
      <MyWorkflowTasks />
      <MyAppraisalTasks />
      <MyWorkflowInbox />
    </MyProfile>
  );
}
