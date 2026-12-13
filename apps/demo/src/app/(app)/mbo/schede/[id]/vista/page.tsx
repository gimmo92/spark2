import { Suspense } from "react";
import type { Metadata } from "next";
import { SchedaSheet } from "@spark/mbo";

export const metadata: Metadata = { title: "Scheda obiettivo · Spark" };

// Schede live in the client store, so the id is read on the client.
export default function SchedaVistaPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <SchedaSheet />
    </Suspense>
  );
}
