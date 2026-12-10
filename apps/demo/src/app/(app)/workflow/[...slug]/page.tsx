import type { Metadata } from "next";
import { WORKFLOW_PAGES, WorkflowArea } from "@spark/core";

// workflow pages come from the core (WORKFLOW_PAGES)
export function generateStaticParams() {
  return WORKFLOW_PAGES.map((p) => ({ slug: [p.slug] }));
}

export async function generateMetadata(props: { params: Promise<{ slug: string[] }> }): Promise<Metadata> {
  const { slug } = await props.params;
  const page = WORKFLOW_PAGES.find((p) => p.slug === slug.join("/"));
  return { title: page ? `${page.title} · Spark` : "Spark" };
}

export default async function WorkflowSubPage(props: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await props.params;
  return <WorkflowArea slug={slug.join("/")} />;
}
