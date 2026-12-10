import { type Bucket, type Comparison } from "@/lib/api";

export type Selection = { from: string; to: string; bucket: Bucket; comparison: Comparison };
export type InsightSelection = { from: string; to: string; comparison: Comparison };

export const emptyDates = { from: "", to: "" };
