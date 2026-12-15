import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AutomationPanel } from "@/components/shared/automation-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { getEnv } from "@/lib/env";
import { AutomationService } from "@/modules/automation/service";

export const dynamic = "force-dynamic";

export default async function AutomationPage() {
  const ctx = await getDashboardContext();
  if (!ctx) redirect("/login");
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "workflows:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>workflows:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const service = new AutomationService();
  const [workflows, runs, deliveries, overview] = await Promise.all([
    service.listWorkflowDefinitions(ws.id),
    service.listWorkflowRuns(ws.id),
    service.listWebhookDeliveries(ws.id),
    service.getOverviewMetrics(ws.id),
  ]);

  const env = getEnv();

  return (
    <AutomationPanel
      key={ws.id}
      workspaceId={ws.id}
      timezone={ws.timezone}
      appUrl={env.NEXT_PUBLIC_APP_URL}
      canWrite={hasPermission(ws.permissions, "workflows:write")}
      canRunAutoPilot={
        hasPermission(ws.permissions, "agents:execute") &&
        hasPermission(ws.permissions, "content:write")
      }
      workflows={workflows}
      runs={runs}
      deliveries={deliveries}
      overview={overview}
    />
  );
}
