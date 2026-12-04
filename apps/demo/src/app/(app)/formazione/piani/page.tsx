import type { Metadata } from "next";
import { TrainingPlans } from "@spark/training";

export const metadata: Metadata = { title: "Piani di formazione · Spark" };

export default function PianiFormazionePage() {
  return <TrainingPlans />;
}
