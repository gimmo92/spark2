import type { Metadata } from "next";
import { SettingsSkills } from "@spark/skills";

export const metadata: Metadata = { title: "Impostazioni competenze · Spark" };

export default function ImpostazioniCompetenzePage() {
  return <SettingsSkills />;
}
