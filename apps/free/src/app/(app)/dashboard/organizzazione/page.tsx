import type { Metadata } from "next";
import { OrgStructurePage } from "@spark/transparency";

export const metadata: Metadata = { title: "Assetto organizzativo · Spark" };

export default function DashboardOrganizzazionePage() {
  return <OrgStructurePage />;
}
