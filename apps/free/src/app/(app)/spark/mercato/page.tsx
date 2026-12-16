import type { Metadata } from "next";
import { Suspense } from "react";
import { MarketPage } from "@spark/core";

export const metadata: Metadata = { title: "Ruoli di mercato · Spark" };

export default function MarketRolesPage() {
  return (
    <Suspense fallback={null}>
      <MarketPage />
    </Suspense>
  );
}
