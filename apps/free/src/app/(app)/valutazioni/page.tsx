import type { Metadata } from "next";
import { AppraisalList } from "@spark/appraisal";

export const metadata: Metadata = { title: "Valutazioni · Spark" };

export default function ValutazioniPage() {
  return <AppraisalList />;
}
