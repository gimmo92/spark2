import type { Metadata } from "next";
import { Suspense } from "react";
import { TrainingCourses } from "@spark/training";

export const metadata: Metadata = { title: "Corsi · Spark" };

// the tab is read from the URL on the client
export default function CorsiPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <TrainingCourses />
    </Suspense>
  );
}
