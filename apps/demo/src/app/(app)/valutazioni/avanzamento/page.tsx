import type { Metadata } from "next";
import { Suspense } from "react";
import { ProgressPage } from "@spark/appraisal";

export const metadata: Metadata = { title: "Avanzamento valutazione · Spark" };

export default function AvanzamentoPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <ProgressPage />
    </Suspense>
  );
}
