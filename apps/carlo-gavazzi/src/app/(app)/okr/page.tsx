import type { Metadata } from "next";
import { OkrPage } from "@spark/okr";

export const metadata: Metadata = { title: "OKR · Spark" };

export default function Page() {
  return <OkrPage />;
}
