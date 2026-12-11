import type { Metadata } from "next";
import { Suspense } from "react";
import { FillPage } from "@spark/appraisal";

export const metadata: Metadata = { title: "Valutazioni da compilare · Spark" };

export default function CompilaPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <FillPage />
    </Suspense>
  );
}
