import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { SeoCenterPanel } from "@/components/shared/seo-center-panel";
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

export default async function SeoCenterPage() {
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

  const service = createMarketingService();
  const [keywords, briefs] = await Promise.all([
    service.listSeoKeywords(ws.id),
    service.listSeoBriefs(ws.id),
  ]);

  const canWrite = hasPermission(ws.permissions, "content:write");
  const canRunAi = canWrite && hasPermission(ws.permissions, "agents:execute");

  return (
    <SeoCenterPanel
      key={ws.id}
      workspaceId={ws.id}
      timezone={ws.timezone}
      canWrite={canWrite}
      canRunAi={canRunAi}
      keywords={keywords}
      briefs={briefs}
    />
  );
}
