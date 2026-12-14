import { Suspense } from "react";
import type { Metadata } from "next";
import { CareerPlans } from "@spark/skills";

export const metadata: Metadata = { title: "Piani di carriera · Spark" };

// tab and open plan live in the URL (?tab=, ?id=)
export default function PianiCarrieraPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <CareerPlans />
    </Suspense>
  );
}
