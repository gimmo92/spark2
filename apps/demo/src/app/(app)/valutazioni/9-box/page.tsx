import type { Metadata } from "next";
import { Suspense } from "react";
import { NineBoxPage } from "@spark/appraisal";

export const metadata: Metadata = { title: "9-box · Spark" };

export default function NineBoxRoute() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <NineBoxPage />
    </Suspense>
  );
}
