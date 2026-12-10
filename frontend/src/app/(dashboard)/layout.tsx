import { cookies } from "next/headers";
import { DashboardShell } from "@/features/shell/dashboard-shell";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const sidebar = (await cookies()).get("sidebar")?.value;
  return (
    <DashboardShell
      sidebar={sidebar === "collapsed" || sidebar === "expanded" ? sidebar : undefined}
    >
      {children}
    </DashboardShell>
  );
}
