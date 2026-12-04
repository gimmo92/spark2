import type { Metadata } from "next";
import { TrainingCertificates } from "@spark/training";

export const metadata: Metadata = { title: "Attestati · Spark" };

export default function AttestatiPage() {
  return <TrainingCertificates />;
}
