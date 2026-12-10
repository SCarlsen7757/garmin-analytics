import type { Metadata } from "next";
import { OverviewPage } from "@/features/overview/home";

export const metadata: Metadata = { title: "Overview" };

export default function Page() {
  return <OverviewPage />;
}
