import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Page not found" };

// Unknown paths render the not-found page inside the dashboard layout.
export default function Page() {
  notFound();
}
