import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LEGAL_DOCUMENTS, LEGAL_VERSION } from "@/legal/documents";

export function generateStaticParams() {
  return LEGAL_DOCUMENTS.map((d) => ({ doc: d.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }): Promise<Metadata> {
  const { doc } = await params;
  const d = LEGAL_DOCUMENTS.find((x) => x.slug === doc);
  return { title: d ? `${d.title} · Spark` : "Spark" };
}

/** Public legal pages (terms, DPA), linked from the registration form. */
export default async function LegalPage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  const d = LEGAL_DOCUMENTS.find((x) => x.slug === doc);
  if (!d) notFound();
  const [y, m, day] = LEGAL_VERSION.split("-");
  return (
    <main className="mx-auto max-w-[760px] px-5 py-10">
      <article className="card p-7">
        <h1 className="text-[18px] font-bold leading-tight">{d.title}</h1>
        <p className="mt-1 text-[12px] text-faint">Versione del {`${day}/${m}/${y}`}</p>
        {d.sections.map((s) => (
          <section key={s.title} className="mt-5">
            <h2 className="text-[13.5px] font-semibold">{s.title}</h2>
            {s.paragraphs.map((p, i) => (
              <p key={i} className="mt-1.5 text-[13px] leading-relaxed text-muted">
                {p}
              </p>
            ))}
          </section>
        ))}
        <nav className="mt-7 flex gap-4 border-t border-line pt-4 text-[12.5px]">
          {LEGAL_DOCUMENTS.filter((x) => x.slug !== d.slug).map((x) => (
            <a key={x.slug} href={`/legal/${x.slug}`} className="font-semibold text-brand hover:underline">
              {x.title}
            </a>
          ))}
        </nav>
      </article>
    </main>
  );
}
