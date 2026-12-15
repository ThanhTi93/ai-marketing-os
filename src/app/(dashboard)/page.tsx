import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AIWorkforcePanel } from "@/components/shared/ai-workforce-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { listConfiguredEnvProviders } from "@/config/ai-providers";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { createDefaultToolRegistry } from "@/core/tools/registry";
import { getEnv } from "@/lib/env";
import { AgentService } from "@/modules/agents/service";
import { CrmService } from "@/modules/crm/service";
import { KnowledgeService } from "@/modules/knowledge/service";
import { createMarketingService } from "@/modules/marketing/service";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

/**
 * Root Home Page (`/`) — The Full-Screen 3D Virtual Office IS the entire AI Marketing OS!
 * All modules, rooms, AI agents, KPIs, and workspace controls live inside this single 3D experience.
 */
export default async function VirtualOfficeHomePage() {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }
  if (!ctx.activeWorkspace) {
    return <WorkspaceOnboarding />;
  }

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "agents:read")) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
        <Card className="max-w-md">
          <CardHeader>
            <div className="flex items-center gap-2 text-amber-600">
              <ShieldAlert className="h-5 w-5" />
              <CardTitle>Không đủ quyền truy cập</CardTitle>
            </div>
            <CardDescription>
              Vai trò {ws.roleName} không có quyền <code>agents:read</code>.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const agentService = new AgentService();
  const kbService = new KnowledgeService();
  const marketingService = createMarketingService();
  const crmService = new CrmService();
  const wsService = new WorkspaceService();
  const canReadKb = hasPermission(ws.permissions, "knowledge:read");
  const canReadContent = hasPermission(ws.permissions, "content:read");
  const canReadLeads = hasPermission(ws.permissions, "leads:read");

  const [
    agents,
    knowledgeBases,
    providers,
    workStatsByAgentId,
    agentOverview,
    kbCounts,
    marketingMetrics,
    crmMetrics,
    businesses,
  ] = await Promise.all([
    agentService.listAgents(ws.id),
    canReadKb ? kbService.listKnowledgeBases(ws.id) : Promise.resolve([]),
    agentService.listProviders(ws.id),
    agentService.getPerAgentWorkStats(ws.id),
    agentService.getOverviewMetrics(ws.id),
    canReadKb ? kbService.getCounts(ws.id) : Promise.resolve(null),
    canReadContent
      ? marketingService.getOverviewMetrics(ws.id)
      : Promise.resolve(null),
    canReadLeads ? crmService.getOverviewMetrics(ws.id) : Promise.resolve(null),
    wsService.listUserBusinesses(ctx.user.id),
  ]);

  const systemStats = {
    totalIdeas: marketingMetrics?.totalIdeas ?? 0,
    totalDrafts: marketingMetrics?.pendingApprovals ?? 0,
    scheduledEntries: marketingMetrics?.scheduledPosts ?? 0,
    totalLeads: crmMetrics?.totalLeads ?? 0,
    totalDocuments: kbCounts?.documentCount ?? 0,
    totalExecutions: agentOverview?.runsLast24h ?? 0,
  };

  const dbProviders = providers
    .filter((p) => p.hasApiKey && p.status === "active")
    .map((p) => p.provider);
  const envProviders = listConfiguredEnvProviders(getEnv());
  const configuredProviders = Array.from(
    new Set([...dbProviders, ...envProviders]),
  );

  const availableTools = createDefaultToolRegistry().listAvailable();

  return (
    <AIWorkforcePanel
      key={ws.id}
      workspaceId={ws.id}
      workspaces={ctx.workspaces.map((w) => ({
        id: w.id,
        name: w.name,
        roleName: w.roleName,
      }))}
      businesses={businesses}
      currentUser={{
        name: ctx.user.name,
        email: ctx.user.email,
        roleName: ws.roleName,
      }}
      canManageAgents={hasPermission(ws.permissions, "agents:manage")}
      canExecuteAgents={hasPermission(ws.permissions, "agents:execute")}
      canManageMembers={hasPermission(ws.permissions, "members:manage")}
      agents={agents}
      configuredProviders={configuredProviders}
      envConfiguredProviders={envProviders}
      workStatsByAgentId={workStatsByAgentId}
      knowledgeBases={knowledgeBases}
      availableTools={availableTools}
      systemStats={systemStats}
    />
  );
}
