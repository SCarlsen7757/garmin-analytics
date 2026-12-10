import { redirect } from "next/navigation";

// The overview lives at the root; keep the old path working.
export default function Page() {
  redirect("/");
}
