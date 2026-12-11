import type { Metadata } from "next";
import { Suspense } from "react";
import { SkillMatrix } from "@spark/appraisal";

export const metadata: Metadata = { title: "Skill matrix · Spark" };

export default function SkillMatrixPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <SkillMatrix />
    </Suspense>
  );
}
