"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Play,
  Power,
  ShieldCheck,
  Sparkles,
  Webhook,
  Workflow,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { LiveMissionControl } from "./live-mission-control";

export interface WorkflowDefinitionRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  workflowType: string;
  scheduleCron: string;
  timezone: string;
  n8nWorkflowId: string | null;
  n8nWebhookUrl: string | null;
  hasWebhookSecret: boolean;
  webhookSecretHint: string | null;
  isEnabled: boolean;
  maxRetries: number;
  templateFile: string | null;
  updatedAt: string | Date;
}

export interface WorkflowRunStepLog {
  step: string;
  status: string;
  message: string;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
}

export interface WorkflowRunRow {
  id: string;
  workflowSlug: string;
  triggerSource: string;
  externalExecutionId: string | null;
  idempotencyKey: string | null;
  status: string;
  currentStep: string;
  stepLogs: WorkflowRunStepLog[];
  summary: Record<string, unknown>;
  errorMessage: string | null;
  correlationId: string;
  startedAt: string | Date;
  completedAt: string | Date | null;
}

export interface WebhookDeliveryRow {
  id: string;
  deliveryId: string;
  eventType: string;
  source: string;
  signatureVerified: boolean;
  status: string;
  workflowRunId: string | null;
  receivedAt: string | Date;
}

const RUN_STATUS_META: Record<
  string,
  {
    label: string;
    variant: "default" | "secondary" | "success" | "warning" | "destructive" | "outline";
  }
> = {
  queued: { label: "Đang chờ", variant: "outline" },
  running: { label: "Đang chạy", variant: "secondary" },
  completed: { label: "Hoàn thành", variant: "success" },
  failed: { label: "Thất bại", variant: "destructive" },
  cancelled: { label: "Đã hủy", variant: "outline" },
  needs_manual_review: { label: "Cần xử lý thủ công", variant: "warning" },
};

interface AutomationPanelProps {
  workspaceId: string;
  timezone: string;
  appUrl: string;
  canWrite: boolean;
  canRunAutoPilot?: boolean;
  workflows: WorkflowDefinitionRow[];
  runs: WorkflowRunRow[];
  deliveries: WebhookDeliveryRow[];
  overview: {
    enabledWorkflows: number;
    runsLast24h: number;
    failedRunsLast24h: number;
    verifiedDeliveriesCount: number;
  };
}

export function AutomationPanel({
  workspaceId,
  timezone,
  appUrl,
  canWrite,
  canRunAutoPilot = false,
  workflows: initialWorkflows,
  runs: initialRuns,
  deliveries: initialDeliveries,
  overview,
}: AutomationPanelProps) {
  const router = useRouter();
  const [workflows, setWorkflows] = React.useState(initialWorkflows);
  const [runs, setRuns] = React.useState(initialRuns);
  const [deliveries, setDeliveries] = React.useState(initialDeliveries);
  const [selectedRunId, setSelectedRunId] = React.useState<string | null>(
    initialRuns[0]?.id ?? null,
  );

  const [seeding, setSeeding] = React.useState(false);
  const [busyIds, setBusyIds] = React.useState<Set<string>>(() => new Set());
  const [rotatedSecret, setRotatedSecret] = React.useState<{
    workflowName: string;
    secret: string;
  } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  function setCardBusy(id: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  React.useEffect(() => {
    setWorkflows(initialWorkflows);
    setRuns(initialRuns);
    setDeliveries(initialDeliveries);
  }, [initialWorkflows, initialRuns, initialDeliveries]);

  async function handleSeedDefaults() {
    setSeeding(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/workflows`, {
        method: "POST",
      });
      const json = (await res.json()) as {
        data?: { createdCount: number; definitions: WorkflowDefinitionRow[] };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể khởi tạo 5 workflow mặc định.");
        return;
      }
      setWorkflows(json.data.definitions);
      setSuccess(
        `Đã khởi tạo xong ${json.data.definitions.length} workflow n8n (tạo mới ${json.data.createdCount}).`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi khởi tạo workflow mặc định.");
    } finally {
      setSeeding(false);
    }
  }

  async function handleToggleEnabled(wf: WorkflowDefinitionRow) {
    setCardBusy(wf.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/workflows/${wf.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isEnabled: !wf.isEnabled }),
        },
      );
      const json = (await res.json()) as {
        data?: { workflow: WorkflowDefinitionRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể thay đổi trạng thái workflow.");
        return;
      }
      setWorkflows((prev) =>
        prev.map((item) => (item.id === wf.id ? json.data!.workflow : item)),
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi cập nhật workflow.");
    } finally {
      setCardBusy(wf.id, false);
    }
  }

  async function handleRotateSecret(wf: WorkflowDefinitionRow) {
    setCardBusy(wf.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/workflows/${wf.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rotateWebhookSecret: true }),
        },
      );
      const json = (await res.json()) as {
        data?: { workflow: WorkflowDefinitionRow; webhookSecret?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể xoay vòng Webhook Secret.");
        return;
      }
      setWorkflows((prev) =>
        prev.map((item) => (item.id === wf.id ? json.data!.workflow : item)),
      );
      if (json.data.webhookSecret) {
        setRotatedSecret({
          workflowName: wf.name,
          secret: json.data.webhookSecret,
        });
      }
      setSuccess(
        `Đã tạo mới HMAC Webhook Secret cho "${wf.name}". Hãy sao chép ngay — secret chỉ hiển thị một lần duy nhất.`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi xoay vòng secret.");
    } finally {
      setCardBusy(wf.id, false);
    }
  }

  async function handleRecordTestRun(wf: WorkflowDefinitionRow) {
    setCardBusy(wf.id, true);
    setError(null);
    setSuccess(null);
    try {
      const idemKey = `manual-${wf.slug}-${Date.now()}`;
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/workflow-runs`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idemKey,
          },
          body: JSON.stringify({
            workflowSlug: wf.slug,
            workflowDefinitionId: wf.id,
            triggerSource: "manual_ui",
            currentStep: "manual_verification",
            stepLogs: [
              {
                step: "manual_verification",
                status: "completed",
                message: `Ghi nhận lượt chạy kiểm thử cho ${wf.slug} kèm Idempotency-Key ${idemKey}`,
              },
            ],
            summary: { mode: "manual_smoke_check", timezone },
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { run: WorkflowRunRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể ghi nhận lượt chạy thử.");
        return;
      }

      // Mark smoke test run completed cleanly and verify response status
      const patchRes = await fetch(
        `/api/v1/workspaces/${workspaceId}/workflow-runs/${json.data.run.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "completed",
            currentStep: "done",
            appendStepLog: {
              step: "done",
              status: "completed",
              message: "Hoàn tất kiểm thử API workflow-runs & Idempotency.",
            },
          }),
        },
      );
      const patchJson = (await patchRes.json()) as {
        data?: { run: WorkflowRunRow };
        error?: { message?: string };
      };
      if (!patchRes.ok || !patchJson.data) {
        setRuns((prev) => [json.data!.run, ...prev]);
        setSelectedRunId(json.data.run.id);
        setError(
          patchJson.error?.message ??
            "Đã tạo lượt chạy nhưng không thể cập nhật trạng thái hoàn tất.",
        );
        router.refresh();
        return;
      }
      const finalRun = patchJson.data.run;
      setRuns((prev) => [finalRun, ...prev]);
      setSelectedRunId(finalRun.id);
      setSuccess(`Đã ghi nhận lượt chạy kiểm thử #${finalRun.id.slice(0, 8)} thành công.`);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi chạy kiểm thử workflow-runs.");
    } finally {
      setCardBusy(wf.id, false);
    }
  }

  async function handleCopySecret(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  const webhookEndpoint = `${appUrl.replace(/\/$/, "")}/api/v1/workspaces/${workspaceId}/webhooks/n8n`;
  const selectedRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;

  // 1-Click Auto-Pilot Daily Cycle state
  const [apTopic, setApTopic] = React.useState("");
  const [apChannel, setApChannel] = React.useState<"facebook" | "tiktok" | "website">("facebook");
  const [apRunning, setApRunning] = React.useState(false);
  const [apResult, setApResult] = React.useState<{
    workflowRunId: string;
    status: string;
    brandName: string;
    steps: Array<{ step: string; status: string; message: string }>;
    artifacts: {
      ideasCreated: number;
      contentId: string | null;
      contentReviewScore: number | null;
      contentReviewVerdict: string | null;
      experimentsCreated: number;
    };
  } | null>(null);

  async function handleRunAutoPilot() {
    setApRunning(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/automation/daily-cycle`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            focusTopic: apTopic.trim() || undefined,
            channel: apChannel,
            desiredIdeasCount: 5,
            refreshWebsiteUrl: true,
            generateGrowthReport: true,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ?? "Không thể chạy Chu kỳ Tự động (Auto-Pilot).",
        );
      }
      setApResult(json.data);
      setSuccess(
        `Auto-Pilot hoàn tất cho ${json.data.brandName}: tạo ${json.data.artifacts.ideasCreated} ý tưởng, 1 bài viết (Quality Gate ${json.data.artifacts.contentReviewScore ?? "—"}/100) và báo cáo tăng trưởng!`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi chạy Auto-Pilot.");
    } finally {
      setApRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Workflow className="h-6 w-6 text-primary" />
            Tự động hóa n8n (Automation Hub)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Điều phối quy trình marketing tự động qua <strong>n8n</strong>, bảo vệ
            bằng Service Account, <strong>Idempotency-Key</strong> và{" "}
            <strong>Webhook HMAC-SHA256 chống replay</strong>.
          </p>
        </div>
        {canWrite && (
          <Button onClick={handleSeedDefaults} disabled={seeding}>
            {seeding ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            Khởi tạo 5 Workflow n8n mặc định
          </Button>
        )}
      </div>

      {/* Live Mission Control — Real-time 6-Step Auto-Pilot Progress */}
      <LiveMissionControl
        workspaceId={workspaceId}
        forceFastPoll={apRunning}
      />

      {/* 1-Click Auto-Pilot Daily Cycle Runner */}
      {canRunAutoPilot && (
        <Card className="border-primary/40 bg-primary/[0.03]">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <CardTitle>
                  Auto-Pilot 1 chạm — Lên kế hoạch &amp; Sản xuất hàng ngày
                </CardTitle>
              </div>
              <Badge variant="success">Phase 8 Auto-Pilot</Badge>
            </div>
            <CardDescription>
              Tự động đọc lại Website trong Hồ sơ doanh nghiệp &rarr; Nghiên cứu
              thị trường &rarr; Sinh 5 ý tưởng lọc trùng &rarr; Viết bài + Chấm
              điểm Quality Gate 100đ (chờ bạn duyệt tại Content Studio) &rarr;
              Lập báo cáo Tăng trưởng.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <input
                type="text"
                suppressHydrationWarning
                value={apTopic}
                onChange={(e) => setApTopic(e.target.value)}
                placeholder="Trọng tâm hôm nay (để trống = AI tự lấy từ Hồ sơ Doanh nghiệp)"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm md:col-span-2"
              />
              <select
                suppressHydrationWarning
                value={apChannel}
                onChange={(e) =>
                  setApChannel(
                    e.target.value as "facebook" | "tiktok" | "website",
                  )
                }
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="facebook">📘 Sản xuất: Bài đăng Facebook Fanpage (Bài đọc, không phân cảnh)</option>
                <option value="tiktok">🎬 Sản xuất: Video ngắn TikTok / Reels (+ Tự dựng .MP4 9:16)</option>
                <option value="website">🌐 Sản xuất: Bài chuẩn SEO Website / Blog (H1/H2/H3)</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={handleRunAutoPilot}
                disabled={apRunning}
              >
                {apRunning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                {apRunning
                  ? "Đội ngũ AI đang chạy toàn bộ chu kỳ..."
                  : "Chạy Auto-Pilot hôm nay (1 chạm)"}
              </Button>
              <span className="text-xs text-muted-foreground">
                Hoặc gọi <code>POST /api/v1/workspaces/{workspaceId}/automation/daily-cycle</code> định kỳ từ n8n mỗi sáng.
              </span>
            </div>

            {apResult && (
              <div className="space-y-2 rounded-lg border border-border bg-card p-3.5 text-xs">
                <p className="font-semibold text-foreground">
                  Kết quả chu kỳ Auto-Pilot (#{apResult.workflowRunId.slice(0, 8)}):
                </p>
                <ul className="space-y-1.5">
                  {apResult.steps.map((s) => (
                    <li
                      key={s.step}
                      className="flex items-start justify-between gap-2 rounded border border-border/60 px-2.5 py-1.5"
                    >
                      <span>
                        <strong>{s.step}:</strong> {s.message}
                      </span>
                      <Badge
                        variant={
                          s.status === "completed"
                            ? "success"
                            : s.status === "failed"
                              ? "destructive"
                              : "secondary"
                        }
                      >
                        {s.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Workflow đang bật</CardDescription>
            <Workflow className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {workflows.filter((w) => w.isEnabled).length} / {workflows.length}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Múi giờ chuẩn: {timezone}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Lượt chạy Workflow (24h)</CardDescription>
            <Activity className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{overview.runsLast24h}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Thất bại 24h: {overview.failedRunsLast24h}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Webhook HMAC đã xác thực</CardDescription>
            <ShieldCheck className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {overview.verifiedDeliveriesCount}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Chống replay theo <code>deliveryId</code> &amp; lệch thời gian &le; 300s
            </p>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {rotatedSecret && (
        <Card className="border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber-600" />
              HMAC Webhook Secret mới cho {rotatedSecret.workflowName} (Chỉ hiển thị 1 lần)
            </CardTitle>
            <CardDescription>
              Dán giá trị này vào biến môi trường{" "}
              <code>AI_MARKETING_OS_WEBHOOK_SECRET</code> trên n8n.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-background px-3 py-1.5 text-xs border border-border break-all">
              {rotatedSecret.secret}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleCopySecret(rotatedSecret.secret)}
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? "Đã sao chép!" : "Sao chép"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setRotatedSecret(null)}
            >
              Ẩn secret
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Connection Guide */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Webhook className="h-4 w-4 text-primary" />
            Thông số kết nối n8n cho Workspace này
          </CardTitle>
          <CardDescription>
            Khởi chạy n8n cục bộ bằng lệnh{" "}
            <code>docker compose --profile automation up -d</code> (mở{" "}
            <code>http://localhost:5678</code>), sau đó import 5 file JSON bên
            dưới (hoàn toàn không chứa secret cứng).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 text-xs">
          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
            <p className="font-semibold text-muted-foreground">
              Workspace ID (AI_MARKETING_OS_WORKSPACE_ID)
            </p>
            <code className="break-all text-foreground">{workspaceId}</code>
          </div>
          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
            <p className="font-semibold text-muted-foreground">
              Inbound n8n Webhook Endpoint (HMAC-SHA256)
            </p>
            <code className="break-all text-foreground">{webhookEndpoint}</code>
          </div>
        </CardContent>
      </Card>

      {/* Workflow Definitions */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Danh mục Workflow n8n ({workflows.length})
        </h2>
        {workflows.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {canWrite ? (
                <>
                  Chưa khởi tạo danh mục workflow n8n. Nhấn{" "}
                  <strong>Khởi tạo 5 Workflow n8n mặc định</strong> ở góc trên bên
                  phải.
                </>
              ) : (
                "Chưa có workflow n8n nào được khởi tạo trong workspace này."
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {workflows.map((wf) => {
              const isBusy = busyIds.has(wf.id);
              return (
              <Card key={wf.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{wf.name}</CardTitle>
                    <Badge
                      variant={wf.isEnabled ? "success" : "outline"}
                      className="shrink-0 whitespace-nowrap"
                    >
                      {wf.isEnabled ? "Đang bật" : "Đang tắt"}
                    </Badge>
                  </div>
                  <CardDescription className="flex flex-wrap items-center gap-2">
                    <code>{wf.slug}</code>
                    <span>•</span>
                    <span>Lịch: {wf.scheduleCron || "Manual"}</span>
                    <span>•</span>
                    <span>{wf.timezone}</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {wf.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="outline">Retry tối đa: {wf.maxRetries}</Badge>
                    <Badge
                      variant={wf.hasWebhookSecret ? "success" : "warning"}
                    >
                      {wf.hasWebhookSecret
                        ? `HMAC Secret: ${wf.webhookSecretHint}`
                        : "Chưa tạo HMAC Secret"}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {wf.templateFile && (
                      <a
                        href={`/api/v1/workspaces/${workspaceId}/workflows/templates/${wf.slug}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Tải JSON Import n8n
                      </a>
                    )}
                    {canWrite && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleToggleEnabled(wf)}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {wf.isEnabled ? "Tắt" : "Bật"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleRotateSecret(wf)}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Xoay vòng Secret
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => handleRecordTestRun(wf)}
                        >
                          <Play className="h-3.5 w-3.5" />
                          Chạy kiểm thử
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Workflow Runs & Detail */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">
              Lịch sử thực thi (Workflow Runs)
            </CardTitle>
            <CardDescription>
              Dữ liệu trực tiếp từ bảng <code>workflow_runs</code> trong PostgreSQL.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {runs.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Chưa có lượt thực thi workflow nào.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th className="py-2 pr-2">Workflow</th>
                      <th className="py-2 pr-2">Nguồn</th>
                      <th className="py-2 pr-2">Trạng thái</th>
                      <th className="py-2">Bắt đầu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {runs.map((run) => {
                      const st = RUN_STATUS_META[run.status] ?? {
                        label: run.status,
                        variant: "outline" as const,
                      };
                      const active = selectedRun?.id === run.id;
                      return (
                        <tr
                          key={run.id}
                          onClick={() => setSelectedRunId(run.id)}
                          className={`cursor-pointer transition-colors ${
                            active ? "bg-accent/60" : "hover:bg-muted/40"
                          }`}
                        >
                          <td className="py-2.5 pr-2 font-medium">
                            {run.workflowSlug}
                            <div className="text-[11px] text-muted-foreground">
                              Bước: {run.currentStep}
                            </div>
                          </td>
                          <td className="py-2.5 pr-2">
                            <Badge variant="outline">{run.triggerSource}</Badge>
                          </td>
                          <td className="py-2.5 pr-2">
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </td>
                          <td className="py-2.5 text-muted-foreground">
                            {formatDateTime(run.startedAt, timezone)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Chi tiết lượt chạy</CardTitle>
            <CardDescription>
              {selectedRun
                ? `Run #${selectedRun.id.slice(0, 8)} • ${selectedRun.workflowSlug}`
                : "Chọn một lượt chạy bên trái để xem log từng bước."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {!selectedRun ? (
              <p className="py-6 text-center text-muted-foreground">
                Chưa có dữ liệu chi tiết.
              </p>
            ) : (
              <>
                {selectedRun.errorMessage && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                    <strong>Lỗi:</strong> {selectedRun.errorMessage}
                  </div>
                )}
                <div className="space-y-1.5">
                  <p className="font-semibold uppercase text-muted-foreground">
                    Nhật ký các bước ({selectedRun.stepLogs.length})
                  </p>
                  {selectedRun.stepLogs.length === 0 ? (
                    <p className="text-muted-foreground">Chưa có log bước nào.</p>
                  ) : (
                    <ul className="space-y-2">
                      {selectedRun.stepLogs.map((log, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-border p-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{log.step}</span>
                            <Badge
                              variant={
                                log.status === "failed"
                                  ? "destructive"
                                  : log.status === "completed"
                                    ? "success"
                                    : "outline"
                              }
                            >
                              {log.status}
                            </Badge>
                          </div>
                          {log.message && (
                            <p className="text-muted-foreground">{log.message}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Inbound Webhook Deliveries */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Nhật ký Webhook n8n (HMAC &amp; Chống Replay)
          </CardTitle>
          <CardDescription>
            Mọi request gửi tới <code>POST /webhooks/n8n</code> đều được xác thực
            chữ ký HMAC-SHA256 và lưu <code>deliveryId</code> duy nhất trong DB.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {deliveries.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Chưa có webhook nào được gửi từ n8n.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="py-2 pr-2">Delivery ID</th>
                    <th className="py-2 pr-2">Sự kiện</th>
                    <th className="py-2 pr-2">HMAC</th>
                    <th className="py-2 pr-2">Trạng thái</th>
                    <th className="py-2">Thời điểm nhận</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2 pr-2 font-mono">{d.deliveryId}</td>
                      <td className="py-2 pr-2">{d.eventType}</td>
                      <td className="py-2 pr-2">
                        <Badge
                          variant={d.signatureVerified ? "success" : "destructive"}
                        >
                          {d.signatureVerified ? "Đã xác thực" : "Không hợp lệ"}
                        </Badge>
                      </td>
                      <td className="py-2 pr-2">
                        <Badge variant="outline">{d.status}</Badge>
                      </td>
                      <td className="py-2 text-muted-foreground">
                        {formatDateTime(d.receivedAt, timezone)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
