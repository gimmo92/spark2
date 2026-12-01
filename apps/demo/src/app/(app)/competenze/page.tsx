import type { Metadata } from "next";
import { SkillLibrary } from "@spark/skills";

export const metadata: Metadata = { title: "Competenze · Spark" };

export default function CompetenzePage() {
  return <SkillLibrary />;
}
