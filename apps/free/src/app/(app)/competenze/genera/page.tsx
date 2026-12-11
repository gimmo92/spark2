import type { Metadata } from "next";
import { SkillGenerate } from "@spark/skills";

export const metadata: Metadata = { title: "Genera competenze · Spark" };

export default function CompetenzeGeneraPage() {
  return <SkillGenerate />;
}
