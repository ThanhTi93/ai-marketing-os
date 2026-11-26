import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layouts/dashboard-shell";
import { getDashboardContext } from "@/core/security/guard";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }

  return (
    <DashboardShell
      user={ctx.user}
      workspaces={ctx.workspaces.map((w) => ({
        id: w.id,
        name: w.name,
        slug: w.slug,
        timezone: w.timezone,
        roleSlug: w.roleSlug,
        roleName: w.roleName,
      }))}
      activeWorkspace={
        ctx.activeWorkspace
          ? {
              id: ctx.activeWorkspace.id,
              name: ctx.activeWorkspace.name,
              slug: ctx.activeWorkspace.slug,
              timezone: ctx.activeWorkspace.timezone,
              roleSlug: ctx.activeWorkspace.roleSlug,
              roleName: ctx.activeWorkspace.roleName,
            }
          : null
      }
    >
      {children}
    </DashboardShell>
  );
}
