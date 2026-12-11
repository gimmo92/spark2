import type { Metadata } from "next";
import { ClimateManage } from "@spark/climate";

export const metadata: Metadata = { title: "Analisi di clima · Spark" };

export default function Page() {
  return <ClimateManage />;
}
