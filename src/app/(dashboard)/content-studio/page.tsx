import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { ContentStudioPanel } from "@/components/shared/content-studio-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{ selected?: string }>;
}

export default async function ContentStudioPage({ searchParams }: PageProps) {
  const ctx = await getDashboardContext();
  if (!ctx) redirect("/login");
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "content:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>content:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const sp = await searchParams;
  const service = createMarketingService();
  const [contents, campaigns] = await Promise.all([
    service.listContents(ws.id),
    service.listCampaigns(ws.id),
  ]);

  const canWrite = hasPermission(ws.permissions, "content:write");
  const canRunAi = canWrite && hasPermission(ws.permissions, "agents:execute");
  const canReview =
    hasPermission(ws.permissions, "content:review") || canWrite;
  const canApprove = hasPermission(ws.permissions, "content:approve");
  const canSchedule =
    hasPermission(ws.permissions, "publishing:read") &&
    (canApprove || hasPermission(ws.permissions, "publishing:execute"));

  return (
    <ContentStudioPanel
      key={ws.id}
      workspaceId={ws.id}
      timezone={ws.timezone}
      canWrite={canWrite}
      canRunAi={canRunAi}
      canReview={canReview}
      canApprove={canApprove}
      canSchedule={canSchedule}
      initialContents={contents}
      initialSelectedId={sp.selected}
      campaigns={campaigns.map((c) => ({ id: c.id, name: c.name }))}
    />
  );
}
