import { redirect } from "next/navigation";
import { BusinessHubPanel } from "@/components/shared/business-hub-panel";
import { getDashboardContext } from "@/core/security/guard";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

export default async function BusinessesPage() {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }
  const wsService = new WorkspaceService();
  const businesses = await wsService.listUserBusinesses(ctx.user.id);

  return (
    <BusinessHubPanel
      activeWorkspaceId={ctx.activeWorkspace?.id ?? ""}
      initialBusinesses={businesses}
    />
  );
}
