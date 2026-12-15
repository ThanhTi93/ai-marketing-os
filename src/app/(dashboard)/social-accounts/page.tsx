import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { SocialAccountsPanel } from "@/components/shared/social-accounts-panel";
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

export const dynamic = "force-dynamic";

export default async function SocialAccountsPage() {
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

  const service = new IntegrationsService();
  const integrations = await service.listIntegrations(ws.id);

  const canManage = hasPermission(ws.permissions, "integrations:manage");
  const canCheckHealth =
    canManage || hasPermission(ws.permissions, "publishing:execute");
  const canAnalyzeAi = hasPermission(ws.permissions, "agents:execute");

  return (
    <SocialAccountsPanel
      key={ws.id}
      workspaceId={ws.id}
      timezone={ws.timezone}
      canManage={canManage}
      canCheckHealth={canCheckHealth}
      canAnalyzeAi={canAnalyzeAi}
      integrations={integrations}
    />
  );
}
