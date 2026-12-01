import type { Metadata } from "next";
import { Suspense } from "react";
import { BenchmarkSearchPage } from "@spark/transparency";

export const metadata: Metadata = { title: "Benchmark · Spark" };

// the searched role is read from the URL on the client
export default function BenchmarkSearchRoute() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <BenchmarkSearchPage sparkDataDoor />
    </Suspense>
  );
}
