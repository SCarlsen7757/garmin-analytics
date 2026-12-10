import type { Metadata } from "next";
import { RunListPage } from "@/features/running/run-list";

export const metadata: Metadata = { title: "Your runs" };

export default function Page() {
  return <RunListPage />;
}
