import type { Metadata } from "next";
import { MyProfile, MyWorkflowInbox } from "@spark/core";
import { MyClimateTasks } from "@spark/climate";

export const metadata: Metadata = { title: "Profilo · Spark" };

export default function ProfiloPage() {
  return (
    <MyProfile>
      <MyClimateTasks />
      <MyWorkflowInbox />
    </MyProfile>
  );
}
