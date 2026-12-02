import type { Metadata } from "next";
import { Suspense } from "react";
import { SalaryReview } from "@spark/transparency";

export const metadata: Metadata = { title: "Salary review · Spark" };

export default function SalaryReviewPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <SalaryReview />
    </Suspense>
  );
}
