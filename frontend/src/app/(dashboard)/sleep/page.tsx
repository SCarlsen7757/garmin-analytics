import type { Metadata } from "next";
import { DailyPage } from "@/features/daily/daily-page";

export const metadata: Metadata = { title: "Sleep" };

export default function Page() {
  return <DailyPage page="sleep" />;
}
