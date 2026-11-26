import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { PublishingPanel } from "@/components/shared/publishing-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { IntegrationsService } from "@/modules/integrations/service";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

export default async function PublishingPage() {
  const ctx = await getDashboardContext();
  if (!ctx) redirect("/login");
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "publishing:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>publishing:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const intService = new IntegrationsService();
  const mktService = createMarketingService();

  const [jobs, integrations, allContents] = await Promise.all([
    intService.listPublishingJobs(ws.id),
    intService.listIntegrations(ws.id),
    hasPermission(ws.permissions, "content:read")
      ? mktService.listContents(ws.id)
      : Promise.resolve([]),
  ]);

  const approvedContents = allContents
    .filter(
      (c) =>
        (c.status === "approved" ||
          c.status === "scheduled" ||
          c.status === "published") &&
        c.approvedVersion !== null &&
        c.approvedVersion === c.currentVersion,
    )
    .map((c) => ({
      id: c.id,
      title: c.title,
      channel: c.channel,
      approvedVersion: c.approvedVersion!,
    }));

  const activeIntegrations = integrations
    .filter(
      (i) =>
        i.status === "active" &&
        (i.platform === "facebook" ||
          i.platform === "tiktok" ||
          i.platform === "website_cms"),
    )
    .map((i) => ({
      id: i.id,
      displayName: i.displayName,
      platform: i.platform,
      mode: i.mode,
      accountIdentifier: i.accountIdentifier,
    }));

  return (
    <PublishingPanel
      key={ws.id}
      workspaceId={ws.id}
      timezone={ws.timezone}
      canPublish={hasPermission(ws.permissions, "publishing:execute")}
      jobs={jobs}
      approvedContents={approvedContents}
      activeIntegrations={activeIntegrations}
    />
  );
}
