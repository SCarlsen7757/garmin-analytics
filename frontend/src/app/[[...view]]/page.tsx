import type { Metadata } from "next";
import { cookies } from "next/headers";
import Dashboard from "@/components/dashboard";
import { getViewTitle } from "@/lib/views";

type ViewParams = Promise<{ view?: string[] }>;

export async function generateMetadata({ params }: { params: ViewParams }): Promise<Metadata> {
  const { view } = await params;
  return { title: getViewTitle(view?.[0] ?? "overview", view?.[1]) };
}

export default async function Page({
  params,
  searchParams,
}: {
  params: ViewParams;
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  const { view } = await params;
  const { range, from, to } = await searchParams;
  const sidebar = (await cookies()).get("sidebar")?.value;
  return (
    <Dashboard
      page={view?.[0] ?? "overview"}
      activityId={view?.[1]}
      range={range ? { preset: range, from: from ?? "", to: to ?? "" } : undefined}
      sidebar={sidebar === "collapsed" || sidebar === "expanded" ? sidebar : undefined}
    />
  );
}
