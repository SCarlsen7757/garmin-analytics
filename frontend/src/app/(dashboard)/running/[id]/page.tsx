import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RunView } from "@/features/running/run-view";

type Params = Promise<{ id: string }>;
const isRunId = (id: string) => /^\d+$/.test(id);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  return { title: isRunId(id) ? "Run details" : "Page not found" };
}

export default async function Page({ params }: { params: Params }) {
  const { id } = await params;
  if (!isRunId(id)) notFound();
  return <RunView id={id} />;
}
