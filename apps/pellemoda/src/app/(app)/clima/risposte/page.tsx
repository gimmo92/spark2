import type { Metadata } from "next";
import { Suspense } from "react";
import { ClimateResults } from "@spark/climate";

export const metadata: Metadata = { title: "Risultati del clima · Spark" };

// the id is read from the URL on the client
export default function Page() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <ClimateResults />
    </Suspense>
  );
}
