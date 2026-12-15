import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AnalyticsPanel } from "@/components/shared/analytics-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { AnalyticsService } from "@/modules/analytics/service";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const ctx = await getDashboardContext();
  if (!ctx) redirect("/login");
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "analytics:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>analytics:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const service = new AnalyticsService();
  const bundle = await service.getDashboardBundle(ws.id, 30);

  return (
    <AnalyticsPanel
      key={ws.id}
      workspaceId={ws.id}
      canWrite={hasPermission(ws.permissions, "content:write")}
      canExecuteAi={hasPermission(ws.permissions, "agents:execute")}
      initialOverview={bundle.overview}
      initialMetrics={bundle.dailyMetrics}
      initialReports={bundle.reports}
      initialExperiments={bundle.experiments}
    />
  );
}
