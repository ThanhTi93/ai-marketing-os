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
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { createDefaultToolRegistry } from "@/core/tools/registry";
import { AgentService } from "@/modules/agents/service";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

export default async function AIWorkforcePage() {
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
      <Card>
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
    );
  }

  const agentService = new AgentService();
  const kbService = new KnowledgeService();
  const canReadKb = hasPermission(ws.permissions, "knowledge:read");

  const [agents, knowledgeBases] = await Promise.all([
    agentService.listAgents(ws.id),
    canReadKb ? kbService.listKnowledgeBases(ws.id) : Promise.resolve([]),
  ]);

  const availableTools = createDefaultToolRegistry().listAvailable();

  return (
    <AIWorkforcePanel
      key={ws.id}
      workspaceId={ws.id}
      canManageAgents={hasPermission(ws.permissions, "agents:manage")}
      agents={agents}
      knowledgeBases={knowledgeBases}
      availableTools={availableTools}
    />
  );
}
