import type { Metadata } from "next";
import { WorkflowArea } from "@spark/core";

export const metadata: Metadata = { title: "Workflow · Spark" };

export default function WorkflowPage() {
  return <WorkflowArea />;
}
