import type { Metadata } from "next";
import { DailyPage } from "@/features/daily/daily-page";

export const metadata: Metadata = { title: "Health" };

export default function Page() {
  return <DailyPage page="health" />;
}
