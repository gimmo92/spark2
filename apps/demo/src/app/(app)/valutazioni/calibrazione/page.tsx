import type { Metadata } from "next";
import { Suspense } from "react";
import { CalibrationPage } from "@spark/appraisal";

export const metadata: Metadata = { title: "Calibrazione · Spark" };

export default function CalibrazionePage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <CalibrationPage />
    </Suspense>
  );
}
