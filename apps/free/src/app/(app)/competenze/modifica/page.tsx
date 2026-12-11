import type { Metadata } from "next";
import { Suspense } from "react";
import { SkillEditorPage } from "@spark/skills";

export const metadata: Metadata = { title: "Competenza · Spark" };

export default function CompetenzeModificaPage() {
  return (
    <Suspense fallback={<div className="card h-40 animate-pulse" />}>
      <SkillEditorPage />
    </Suspense>
  );
}
