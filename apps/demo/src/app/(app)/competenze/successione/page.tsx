import type { Metadata } from "next";
import { SuccessionPlans } from "@spark/skills";

export const metadata: Metadata = { title: "Piani di successione · Spark" };

export default function SuccessionePage() {
  return <SuccessionPlans />;
}
