import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { CrmPanel } from "@/components/shared/crm-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { CrmService } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

interface CrmPageProps {
  searchParams: Promise<{ leadId?: string }>;
}

export default async function CrmPage({ searchParams }: CrmPageProps) {
  const ctx = await getDashboardContext();
  if (!ctx) redirect("/login");
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "leads:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>leads:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { leadId } = await searchParams;
  const crmService = new CrmService();
  const { leads, metrics } = await crmService.listLeads(ws.id);

  return (
    <CrmPanel
      key={ws.id}
      workspaceId={ws.id}
      canManage={hasPermission(ws.permissions, "leads:manage")}
      canExecuteAi={hasPermission(ws.permissions, "agents:execute")}
      initialLeads={leads}
      initialMetrics={metrics}
      initialLeadId={leadId}
    />
  );
}
