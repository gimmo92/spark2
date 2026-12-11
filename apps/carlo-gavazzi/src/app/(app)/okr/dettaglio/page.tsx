import type { Metadata } from "next";
import { Suspense } from "react";
import { OkrDetail } from "@spark/okr";

export const metadata: Metadata = { title: "OKR · Spark" };

// the id is read from the URL on the client
export default function Page() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <OkrDetail />
    </Suspense>
  );
}
