import type { Metadata } from "next";
import { Suspense } from "react";
import { IndividualReport } from "@spark/appraisal";

export const metadata: Metadata = { title: "Report individuale · Spark" };

export default function ReportPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <IndividualReport />
    </Suspense>
  );
}
