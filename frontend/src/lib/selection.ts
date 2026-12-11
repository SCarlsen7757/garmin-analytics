import { type Bucket } from "@/lib/api";

export type Selection = { from: string; to: string; bucket: Bucket };
export type InsightSelection = { from: string; to: string };

export const emptyDates = { from: "", to: "" };
