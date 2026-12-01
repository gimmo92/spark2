import type { Metadata } from "next";
import { Suspense } from "react";
import { AppraisalWizardPage } from "@spark/appraisal";

export const metadata: Metadata = { title: "Nuova valutazione · Spark" };

export default function CreaPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <AppraisalWizardPage />
    </Suspense>
  );
}
