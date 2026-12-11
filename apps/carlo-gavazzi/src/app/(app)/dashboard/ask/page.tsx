import type { Metadata } from "next";
import { AskMyDataPage } from "@spark/core";

export const metadata: Metadata = { title: "Chiedi all'AI · Spark" };

export default function AskPage() {
  return <AskMyDataPage />;
}
