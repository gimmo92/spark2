import type { Metadata } from "next";
import { MyProfile } from "@spark/core";
import { MyWorkflowTasks } from "@spark/mbo";

export const metadata: Metadata = { title: "Profilo · Spark" };

export default function ProfiloPage() {
  return (
    <MyProfile>
      <MyWorkflowTasks />
    </MyProfile>
  );
}
