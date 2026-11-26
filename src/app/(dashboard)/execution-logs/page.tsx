import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot, ShieldAlert, TerminalSquare } from "lucide-react";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { formatDateTime } from "@/lib/utils";
import { AgentService } from "@/modules/agents/service";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

export default async function ExecutionLogsPage() {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  const canReadAgents = hasPermission(ws.permissions, "agents:read");
  const canReadAudit = hasPermission(ws.permissions, "audit:read");

  if (!canReadAgents && !canReadAudit) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò hiện tại ({ws.roleName}) không có quyền xem nhật ký thực thi
            hoặc kiểm toán.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const agentService = new AgentService();
  const wsService = new WorkspaceService();

  const [executionsData, auditData] = await Promise.all([
    canReadAgents
      ? agentService.listExecutions(ws.id, { limit: 30, offset: 0 })
      : Promise.resolve(null),
    canReadAudit
      ? wsService.listAuditLogs(ws.id, { limit: 30, offset: 0 })
      : Promise.resolve(null),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Nhật ký thực thi AI Agent & Kiểm toán (Audit Logs)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Theo dõi toàn bộ lượt chạy AI Agent (token, chi phí USD, latency) và
            nhật ký bảo mật của workspace <strong>{ws.name}</strong>.
          </p>
        </div>
        <Link
          href="/agent-playground"
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <TerminalSquare className="h-4 w-4" />
          Mở Agent Playground
        </Link>
      </div>

      {/* Section 1: AI Agent Execution Logs */}
      {executionsData && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-primary" />
                <CardTitle>Lịch sử thực thi AI Agent</CardTitle>
              </div>
              <CardDescription>
                Tổng {executionsData.total} lượt chạy •{" "}
                {executionsData.totalTokens.toLocaleString("vi-VN")} tokens •
                Ước tính chi phí: ${executionsData.totalCostUsd.toFixed(6)}
              </CardDescription>
            </div>
            <Badge variant="outline">
              {executionsData.items.length} / {executionsData.total} gần nhất
            </Badge>
          </CardHeader>
          <CardContent className="p-0">
            {executionsData.items.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Chưa có lượt thực thi AI Agent nào. Hãy vào{" "}
                <Link
                  href="/agent-playground"
                  className="font-medium text-primary hover:underline"
                >
                  Agent Playground
                </Link>{" "}
                để chạy thử.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">Thời gian</th>
                      <th className="px-4 py-3 font-medium">Agent & Prompt</th>
                      <th className="px-4 py-3 font-medium">Model</th>
                      <th className="px-4 py-3 font-medium">Trạng thái</th>
                      <th className="px-4 py-3 font-medium">Token / Chi phí</th>
                      <th className="px-4 py-3 font-medium">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {executionsData.items.map((ex) => (
                      <tr key={ex.id} className="hover:bg-muted/30">
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {formatDateTime(ex.createdAt, ws.timezone)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium">
                            {ex.agentName}{" "}
                            <span className="text-xs text-muted-foreground">
                              (v{ex.promptVersion})
                            </span>
                          </p>
                          <p className="max-w-xs truncate text-xs text-muted-foreground">
                            {ex.errorCode
                              ? `${ex.errorCode}: ${ex.errorMessage ?? ""}`
                              : ex.decisionSummary ?? "—"}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                          {ex.provider}/{ex.modelName}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              ex.status === "completed"
                                ? "success"
                                : ex.status === "timeout"
                                  ? "warning"
                                  : "destructive"
                            }
                          >
                            {ex.status}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">
                          <p className="font-medium">{ex.totalTokens} tok</p>
                          <p className="text-muted-foreground">
                            ${ex.estimatedCostUsd.toFixed(6)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {ex.durationMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Section 2: Security Audit Logs */}
      {auditData && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Nhật ký kiểm toán bảo mật (Audit Logs)</CardTitle>
              <CardDescription>
                Hiển thị {auditData.items.length} / {auditData.total} sự kiện
                gần nhất
              </CardDescription>
            </div>
            <Badge variant="outline">Tổng {auditData.total} sự kiện</Badge>
          </CardHeader>
          <CardContent className="p-0">
            {auditData.items.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Chưa có bản ghi kiểm toán nào.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">Thời gian</th>
                      <th className="px-4 py-3 font-medium">Hành động</th>
                      <th className="px-4 py-3 font-medium">Chủ thể</th>
                      <th className="px-4 py-3 font-medium">Tài nguyên</th>
                      <th className="px-4 py-3 font-medium">Correlation ID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {auditData.items.map((log) => (
                      <tr key={log.id} className="hover:bg-muted/30">
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {formatDateTime(log.createdAt, ws.timezone)}
                        </td>
                        <td className="px-4 py-3 font-medium">{log.action}</td>
                        <td className="px-4 py-3">
                          <Badge variant="secondary">{log.actorType}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {log.resourceType}
                          {log.resourceId
                            ? ` (${log.resourceId.slice(0, 8)}…)`
                            : ""}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                          {log.correlationId ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
