import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Activity,
  Bot,
  CalendarDays,
  CheckCircle2,
  Coins,
  Lightbulb,
  Lock,
  PenTool,
  Settings,
  TerminalSquare,
} from "lucide-react";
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
import { IntegrationsService } from "@/modules/integrations/service";
import { KnowledgeService } from "@/modules/knowledge/service";
import { createMarketingService } from "@/modules/marketing/service";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }

  if (!ctx.activeWorkspace) {
    return <WorkspaceOnboarding />;
  }

  const ws = ctx.activeWorkspace;
  const canReadMembers = hasPermission(ws.permissions, "members:read");
  const canManageServiceAccounts = hasPermission(
    ws.permissions,
    "service_accounts:manage",
  );
  const canReadAudit = hasPermission(ws.permissions, "audit:read");
  const canReadAgents = hasPermission(ws.permissions, "agents:read");
  const canReadKnowledge = hasPermission(ws.permissions, "knowledge:read");
  const canReadContent = hasPermission(ws.permissions, "content:read");
  const canReadPublishing = hasPermission(ws.permissions, "publishing:read");

  const wsService = new WorkspaceService();
  const agentService = new AgentService();
  const knowledgeService = new KnowledgeService();
  const marketingService = createMarketingService();
  const integrationsService = new IntegrationsService();

  const [stats, agentMetrics, kbCounts, marketingMetrics, integrationMetrics] =
    await Promise.all([
      wsService.getOverviewStats(ws.id, {
        includeMembers: canReadMembers,
        includeServiceAccounts: canManageServiceAccounts,
        includeAudit: canReadAudit,
      }),
      canReadAgents
        ? agentService.getOverviewMetrics(ws.id)
        : Promise.resolve(null),
      canReadKnowledge
        ? knowledgeService.getCounts(ws.id)
        : Promise.resolve(null),
      canReadContent || canReadPublishing
        ? marketingService.getOverviewMetrics(ws.id)
        : Promise.resolve(null),
      canReadPublishing
        ? integrationsService.getOverviewMetrics(ws.id)
        : Promise.resolve(null),
    ]);

  const upcomingMetrics = [
    {
      label: "Thu hút Khách hàng tiềm năng & CRM Pipeline",
      phase: "Phase 7",
      status: "Sắp triển khai",
    },
    {
      label: "Phân tích hiệu quả kênh & Thử nghiệm tăng trưởng",
      phase: "Phase 8",
      status: "Chờ triển khai",
    },
    {
      label: "Production Hardening, E2E & Backup/Restore",
      phase: "Phase 9",
      status: "Chờ triển khai",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">
              Tổng quan — {ws.name}
            </h1>
            <Badge variant="success">Phase 6 Active</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Nền tảng RBAC đa Workspace, 18 AI Marketing Agent, Kho tri thức,
            Content Studio + Quality Gate 100 điểm, SEO, Tự động hóa n8n &amp;
            Tích hợp Xuất bản đa kênh đang hoạt động trực tiếp trên PostgreSQL.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/content-studio"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <PenTool className="h-4 w-4" />
            Content Studio
          </Link>
          <Link
            href="/agent-playground"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            <TerminalSquare className="h-4 w-4" />
            Agent Playground
          </Link>
          <Link
            href="/settings"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            <Settings className="h-4 w-4" />
            Quản trị Workspace
          </Link>
        </div>
      </div>

      {/* Live PostgreSQL Operational Metrics (Strictly RBAC-gated) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Ý tưởng nội dung</CardDescription>
            <Lightbulb className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {canReadContent && marketingMetrics !== null
                ? marketingMetrics.totalIdeas
                : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {canReadContent ? (
                <Link href="/idea-center" className="text-primary hover:underline">
                  Mở Trung tâm ý tưởng →
                </Link>
              ) : (
                "Cần quyền content:read"
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Bài viết chờ phê duyệt</CardDescription>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {canReadContent && marketingMetrics !== null
                ? marketingMetrics.pendingApprovals
                : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {canReadContent ? (
                <Link
                  href="/content-studio"
                  className="text-primary hover:underline"
                >
                  Đạt Quality Gate (&ge;85đ), chờ duyệt →
                </Link>
              ) : (
                "Cần quyền content:read"
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Xuất bản &amp; Kênh kết nối</CardDescription>
            <CalendarDays className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {canReadPublishing && integrationMetrics !== null
                ? `${integrationMetrics.publishedJobs} bài • ${integrationMetrics.activeIntegrations} kênh`
                : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {canReadPublishing && marketingMetrics !== null ? (
                <Link
                  href="/publishing"
                  className="text-primary hover:underline"
                >
                  {marketingMetrics.scheduledPosts} đã lên lịch
                  {integrationMetrics && integrationMetrics.failedJobs > 0
                    ? ` • ${integrationMetrics.failedJobs} lỗi cần retry`
                    : ""}{" "}
                  →
                </Link>
              ) : (
                "Cần quyền publishing:read"
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>AI Agents</CardDescription>
            <Bot className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {agentMetrics !== null
                ? `${agentMetrics.activeAgents} / ${agentMetrics.totalAgents}`
                : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {canReadAgents
                ? `${kbCounts ? `${kbCounts.documentCount} tài liệu KB • ` : ""}Đang hoạt động / Tổng Agent`
                : "Cần quyền agents:read"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Lượt chạy & Chi phí AI (24h)</CardDescription>
            <Coins className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {agentMetrics !== null ? agentMetrics.runsLast24h : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {agentMetrics !== null
                ? `${agentMetrics.tokensLast24h.toLocaleString("vi-VN")} tokens • $${agentMetrics.costLast24hUsd.toFixed(4)}`
                : "Cần quyền agents:read"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Sự kiện Audit (24 giờ)</CardDescription>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {stats.auditEventsLast24h !== null
                ? stats.auditEventsLast24h
                : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {canReadAudit
                ? `${stats.memberCount ?? "—"} thành viên • ${ws.timezone}`
                : "Cần quyền audit:read để xem thống kê"}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent Real Audit Activity */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Hoạt động gần đây</CardTitle>
              <CardDescription>
                Dữ liệu thực tế từ bảng <code>audit_logs</code> của workspace
              </CardDescription>
            </div>
            {canReadAudit && (
              <Link
                href="/execution-logs"
                className="text-xs font-medium text-primary hover:underline"
              >
                Xem tất cả
              </Link>
            )}
          </CardHeader>
          <CardContent>
            {!canReadAudit ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
                <Lock className="h-4 w-4 shrink-0" />
                <span>
                  Vai trò <strong>{ws.roleName}</strong> không có quyền{" "}
                  <code>audit:read</code> để xem nhật ký kiểm toán bảo mật.
                </span>
              </div>
            ) : !stats.recentAuditLogs || stats.recentAuditLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Chưa có sự kiện nào được ghi nhận trong workspace này.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {stats.recentAuditLogs.map((log) => (
                  <li
                    key={log.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {log.action}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {log.actorType} • {log.resourceType}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatDateTime(log.createdAt, ws.timezone)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Honest Upcoming Phase Metrics */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              <CardTitle>Lộ trình các phân hệ tiếp theo</CardTitle>
            </div>
            <CardDescription>
              Các chỉ số mở rộng sẽ hiển thị dữ liệu thật ngay khi từng Phase
              tương ứng được triển khai.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {upcomingMetrics.map((metric) => (
                <li
                  key={metric.label}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <span className="text-foreground">{metric.label}</span>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{metric.phase}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {metric.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
