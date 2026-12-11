import type { Metadata } from "next";
import { AskMyDataPage } from "@spark/core";

export const metadata: Metadata = { title: "Ask my data · Spark" };

export default function AskPage() {
  return <AskMyDataPage />;
}
