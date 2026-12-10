import type { Metadata } from "next";
import { RunningPage } from "@/features/running/running-page";

export const metadata: Metadata = { title: "Running" };

export default function Page() {
  return <RunningPage />;
}
