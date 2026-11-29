import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "@spark/core";
import { LEGAL_VERSION } from "@/legal/documents";

export const metadata: Metadata = { title: "Registrazione · Spark" };

const TERMS = {
  version: LEGAL_VERSION,
  links: [
    { href: "/legal/termini", label: "Condizioni del servizio" },
    { href: "/legal/dpa", label: "Accordo sul trattamento dei dati (DPA)" },
  ],
};

export default function RegistrazionePage() {
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <Suspense fallback={<div className="card h-[480px] w-full max-w-[400px] animate-pulse" />}>
        <RegisterForm terms={TERMS} />
      </Suspense>
    </main>
  );
}
