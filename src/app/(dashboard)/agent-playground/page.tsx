import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AgentPlaygroundPanel } from "@/components/shared/agent-playground-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { createDefaultToolRegistry } from "@/core/tools/registry";
import { AgentService } from "@/modules/agents/service";

export const dynamic = "force-dynamic";

interface AgentPlaygroundPageProps {
  searchParams: Promise<{ agentId?: string }>;
}

export default async function AgentPlaygroundPage({
  searchParams,
}: AgentPlaygroundPageProps) {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }
  if (!ctx.activeWorkspace) {
    return <WorkspaceOnboarding />;
  }

  const ws = ctx.activeWorkspace;
  const canReadAgents = hasPermission(ws.permissions, "agents:read");
  if (!canReadAgents) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò hiện tại ({ws.roleName}) không có quyền{" "}
            <code>agents:read</code> để mở Agent Playground.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const resolvedSearch = await searchParams;
  const service = new AgentService();
  const [agents, providers] = await Promise.all([
    service.listAgents(ws.id),
    service.listProviders(ws.id),
  ]);

  // If ?agentId=... is passed from AI Workforce, place that agent first
  const requestedId = resolvedSearch.agentId?.trim();
  const orderedAgents =
    requestedId && agents.some((a) => a.id === requestedId)
      ? [
          ...agents.filter((a) => a.id === requestedId),
          ...agents.filter((a) => a.id !== requestedId),
        ]
      : agents;

  const firstAgentDetail = orderedAgents[0]
    ? await service.getAgentDetail(ws.id, orderedAgents[0].id)
    : null;

  const availableTools = createDefaultToolRegistry().listAvailable();

  return (
    <AgentPlaygroundPanel
      key={ws.id}
      workspaceId={ws.id}
      canManageAgents={hasPermission(ws.permissions, "agents:manage")}
      canExecuteAgents={hasPermission(ws.permissions, "agents:execute")}
      initialAgents={orderedAgents}
      initialPrompts={
        firstAgentDetail
          ? firstAgentDetail.prompts.map((p) => ({
              ...p,
              createdAt: p.createdAt.toISOString(),
            }))
          : []
      }
      initialProviders={providers}
      availableTools={availableTools}
    />
  );
}
