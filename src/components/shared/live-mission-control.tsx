"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  GitBranch,
  List,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Wrench,
  XCircle,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AgentCharacterAvatar } from "./agent-character-avatar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface WorkflowStepLog {
  step: string;
  status: string;
  message: string;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
}

interface ActiveWorkflowRun {
  id: string;
  workflowSlug: string;
  triggerSource: string;
  status: string;
  currentStep: string;
  stepLogs: WorkflowStepLog[];
  startedAt: string;
  completedAt: string | null;
}

interface LiveExecutionItem {
  id: string;
  agentId: string;
  agentName: string;
  agentSlug: string;
  department: string;
  status: string;
  modelProvider: string;
  modelName: string;
  decisionSummary: string | null;
  errorMessage: string | null;
  totalTokens: number;
  durationMs: number;
  toolsUsed: string[];
  stepCount: number;
  startedAt: string;
  completedAt: string | null;
}

export interface LiveAgentCardTelemetry {
  phase: string;
  statusText: string;
  activeTool: string | null;
  progressPct: number;
  startedAtMs: number;
  updatedAtMs: number;
}

export interface LiveHandoffEventClient {
  id: string;
  fromSlug: string;
  fromName: string;
  toSlug: string;
  toName: string;
  type: "handoff" | "meeting" | "debate" | "approve" | "revise";
  message: string;
  createdAtMs: number;
}

interface LiveExecutionDetail {
  execution: {
    id: string;
    provider: string;
    modelName: string;
    status: string;
    inputPayload: Record<string, unknown> | null;
    contextSummary: string | null;
    outputPayload: Record<string, unknown> | null;
    decisionSummary: string | null;
    errorMessage: string | null;
    totalTokens: number;
    durationMs: number;
  };
  steps: Array<{
    stepOrder: number;
    stepType: string;
    toolName: string | null;
    status: string;
    summary: string;
    durationMs: number;
  }>;
}

function formatXRayOutput(output: Record<string, unknown> | null): string {
  if (!output) return "";
  const lines: string[] = [];
  if (typeof output.title === "string" && output.title.trim()) {
    lines.push(`📌 Tiêu đề: ${output.title.trim()}`);
  }
  if (typeof output.verdict === "string") {
    lines.push(
      `🛡️ Phán quyết QA: ${output.verdict} (${typeof output.totalScore === "number" ? `${output.totalScore}/100đ` : "—"})`,
    );
  }
  if (typeof output.hookFirst3Seconds === "string" && output.hookFirst3Seconds.trim()) {
    lines.push(`⚡ Hook 3s đầu: ${output.hookFirst3Seconds.trim()}`);
  } else if (typeof output.hook === "string" && output.hook.trim()) {
    lines.push(`⚡ Hook: ${output.hook.trim()}`);
  }
  if (typeof output.body === "string" && output.body.trim()) {
    lines.push(`\n${output.body.trim()}`);
  }
  if (Array.isArray(output.ideas) && output.ideas.length > 0) {
    const items = (output.ideas as Array<Record<string, unknown>>)
      .slice(0, 6)
      .map(
        (i, idx) =>
          `${idx + 1}. [${String(i.channel ?? "multi")}] ${String(i.title ?? "")} (${Number(i.score ?? 80)}đ)`,
      );
    lines.push(`💡 Ý tưởng đã sinh:\n${items.join("\n")}`);
  }
  if (Array.isArray(output.issues) && output.issues.length > 0) {
    const issues = (output.issues as Array<Record<string, unknown>>)
      .slice(0, 5)
      .map(
        (iss, idx) =>
          `${idx + 1}. [${String(iss.severity ?? "medium")}] ${String(iss.message ?? iss.issue ?? "")}`,
      );
    lines.push(`⚠️ Lỗi QA chỉ ra:\n${issues.join("\n")}`);
  }
  if (typeof output.cta === "string" && output.cta.trim()) {
    lines.push(`\n👉 CTA: ${output.cta.trim()}`);
  }
  if (lines.length === 0 && typeof output.decisionSummary === "string") {
    lines.push(output.decisionSummary);
  }
  return lines.join("\n").trim().slice(0, 2000);
}

interface LiveActivityPayload {
  isRunning: boolean;
  activeAgentSlugs: string[];
  liveAgentsBySlug?: Record<string, LiveAgentCardTelemetry>;
  handoffs?: LiveHandoffEventClient[];
  activeWorkflowRun: ActiveWorkflowRun | null;
  recentExecutions: LiveExecutionItem[];
  polledAt: string;
}

const PIPELINE_STAGES = [
  {
    key: "refresh_website",
    label: "1. Website & Sitemap",
    agentLabel: "Website Manager",
    href: "/knowledge-base",
  },
  {
    key: "web_learning",
    label: "2. Học tin Internet",
    agentLabel: "Trend Hunter",
    href: "/knowledge-base",
  },
  {
    key: "market_research",
    label: "3. Nghiên cứu TT",
    agentLabel: "Market Researcher",
    href: "/market-research",
  },
  {
    key: "generate_ideas",
    label: "4. Sinh 5 Ý tưởng",
    agentLabel: "Idea Generator",
    href: "/idea-center",
  },
  {
    key: "content_and_qa",
    label: "5. Viết + QA + Tự sửa",
    agentLabel: "Writer & QA Gate",
    href: "/content-studio",
  },
  {
    key: "growth_report",
    label: "6. Báo cáo Tăng trưởng",
    agentLabel: "Growth Optimizer",
    href: "/analytics",
  },
] as const;

function getResultHrefForSlug(slug: string): string {
  switch (slug) {
    case "market-researcher":
      return "/market-research";
    case "trend-hunter":
      return "/trend-explorer";
    case "idea-generator":
      return "/idea-center";
    case "seo-specialist":
      return "/seo-center";
    case "content-writer":
    case "copywriter":
    case "video-creator":
    case "content-critic":
    case "quality-assurance":
      return "/content-studio";
    case "lead-generation":
      return "/leads";
    case "sales-assistant":
    case "customer-care":
      return "/crm";
    case "data-analyst":
    case "growth-optimizer":
      return "/analytics";
    default:
      return "/execution-logs";
  }
}

function formatDuration(ms: number): string {
  if (!ms || ms < 0) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(iso).getTime()) / 1000),
  );
  if (diffSec < 10) return "vừa xong";
  if (diffSec < 60) return `${diffSec} giây trước`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  return `${Math.floor(diffHr / 24)} ngày trước`;
}

interface LiveMissionControlProps {
  workspaceId: string;
  /** Forces fast 2.5s polling (e.g. while user clicked Auto-Pilot on /automation) */
  forceFastPoll?: boolean;
  /** Compact mode hides the secondary execution list when embedded inside Auto-Pilot card */
  compact?: boolean;
  onLiveStateChange?: (state: {
    activeAgentSlugs: string[];
    liveAgentsBySlug: Record<string, LiveAgentCardTelemetry>;
    handoffs: LiveHandoffEventClient[];
    recentExecutions: LiveExecutionItem[];
    isRunning: boolean;
  }) => void;
}

export function LiveMissionControl({
  workspaceId,
  forceFastPoll = false,
  compact = false,
  onLiveStateChange,
}: LiveMissionControlProps) {
  const [data, setData] = React.useState<LiveActivityPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [paused, setPaused] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const onLiveStateChangeRef = React.useRef(onLiveStateChange);
  onLiveStateChangeRef.current = onLiveStateChange;

  const fetchLive = React.useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/agents/live-activity`,
          { cache: "no-store" },
        );
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(
            json.error?.message ?? "Không thể tải tiến độ trực tiếp.",
          );
        }
        const payload = json.data as LiveActivityPayload;
        setData(payload);
        setError(null);
        onLiveStateChangeRef.current?.({
          activeAgentSlugs: payload.activeAgentSlugs,
          liveAgentsBySlug: payload.liveAgentsBySlug ?? {},
          handoffs: payload.handoffs ?? [],
          recentExecutions: payload.recentExecutions ?? [],
          isRunning: payload.isRunning,
        });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Lỗi kết nối tiến độ trực tiếp.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [workspaceId],
  );

  React.useEffect(() => {
    void fetchLive(false);
  }, [fetchLive]);

  React.useEffect(() => {
    if (paused) return;
    const intervalMs = forceFastPoll || data?.isRunning ? 2000 : 12000;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchLive(false);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [paused, forceFastPoll, data?.isRunning, fetchLive]);

  const run = data?.activeWorkflowRun ?? null;
  const stepLogMap = React.useMemo(() => {
    const map = new Map<string, WorkflowStepLog>();
    for (const log of run?.stepLogs ?? []) {
      map.set(log.step, log);
    }
    return map;
  }, [run]);

  const completedStagesCount = PIPELINE_STAGES.filter((st) => {
    const log = stepLogMap.get(st.key);
    return log && (log.status === "completed" || log.status === "skipped");
  }).length;
  const progressPct = run
    ? run.status === "completed"
      ? 100
      : Math.round((completedStagesCount / PIPELINE_STAGES.length) * 100)
    : 0;

  const [viewMode, setViewMode] = React.useState<"diagram" | "list">("diagram");
  const [selectedChainIdx, setSelectedChainIdx] = React.useState(0);
  const [expandedExecId, setExpandedExecId] = React.useState<string | null>(null);
  const [execDetailsById, setExecDetailsById] = React.useState<
    Record<string, LiveExecutionDetail>
  >({});
  const [loadingDetailId, setLoadingDetailId] = React.useState<string | null>(null);
  const [evalByExecId, setEvalByExecId] = React.useState<
    Record<string, "saving" | "PASS" | "REVISE">
  >({});
  const [reviseOpenForId, setReviseOpenForId] = React.useState<string | null>(
    null,
  );
  const [reviseNoteByExecId, setReviseNoteByExecId] = React.useState<
    Record<string, string>
  >({});

  const executionChains = React.useMemo(() => {
    const raw = data?.recentExecutions ?? [];
    if (raw.length === 0) return [];
    // Sort chronologically (oldest -> newest) so we can cluster sequential AI->AI runs
    const chrono = [...raw].sort(
      (a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
    );
    const clusters: LiveExecutionItem[][] = [];
    let current: LiveExecutionItem[] = [];
    for (const item of chrono) {
      const prev = current[current.length - 1];
      if (!prev) {
        current.push(item);
        continue;
      }
      const gapMs =
        new Date(item.startedAt).getTime() -
        new Date(prev.completedAt ?? prev.startedAt).getTime();
      if (gapMs <= 120_000) {
        current.push(item);
      } else {
        clusters.push(current);
        current = [item];
      }
    }
    if (current.length > 0) clusters.push(current);
    // Return newest chain first, while keeping nodes inside each chain in AI->AI order
    return clusters.reverse();
  }, [data?.recentExecutions]);

  const activeChain = executionChains[selectedChainIdx] ?? executionChains[0] ?? [];

  async function ensureExecutionDetail(executionId: string) {
    if (execDetailsById[executionId]) return;
    setLoadingDetailId(executionId);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agent-executions/${executionId}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const json = (await res.json()) as { data?: LiveExecutionDetail };
        if (json.data) {
          setExecDetailsById((prev) => ({ ...prev, [executionId]: json.data! }));
        }
      }
    } finally {
      setLoadingDetailId((cur) => (cur === executionId ? null : cur));
    }
  }

  async function toggleXRay(executionId: string) {
    if (expandedExecId === executionId) {
      setExpandedExecId(null);
      return;
    }
    setExpandedExecId(executionId);
    await ensureExecutionDetail(executionId);
  }

  async function selectDiagramNode(executionId: string) {
    setExpandedExecId((prev) => (prev === executionId ? null : executionId));
    await ensureExecutionDetail(executionId);
  }

  async function submitQuickEval(
    executionId: string,
    verdict: "PASS" | "REVISE",
    agentName: string,
    customNote?: string,
  ) {
    setEvalByExecId((prev) => ({ ...prev, [executionId]: "saving" }));
    try {
      const trimmedNote = customNote?.trim();
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agent-executions/${executionId}/evaluate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            score: verdict === "PASS" ? 95 : 45,
            verdict,
            feedback:
              trimmedNote ||
              (verdict === "PASS"
                ? `Người quản trị xác nhận lượt chạy của ${agentName} làm đúng yêu cầu.`
                : `Người quản trị đánh dấu lượt chạy của ${agentName} cần chỉnh sát hơn ở lần sau.`),
          }),
        },
      );
      if (res.ok) {
        setEvalByExecId((prev) => ({ ...prev, [executionId]: verdict }));
        setReviseOpenForId((cur) => (cur === executionId ? null : cur));
      }
    } catch {
      setEvalByExecId((prev) => {
        const next = { ...prev };
        delete next[executionId];
        return next;
      });
    }
  }

  function renderXRayDetails(ex: LiveExecutionItem) {
    const detail = execDetailsById[ex.id];
    const promptText =
      detail?.execution.inputPayload &&
      typeof detail.execution.inputPayload.prompt === "string"
        ? detail.execution.inputPayload.prompt
        : null;
    const outputText = detail
      ? formatXRayOutput(detail.execution.outputPayload)
      : "";
    const evalState = evalByExecId[ex.id];

    return (
      <div className="space-y-2 text-[11px]">
        {loadingDetailId === ex.id && !detail ? (
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Đang tải nhật ký từng bước của {ex.agentName}...
          </p>
        ) : detail ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
              <div className="flex flex-wrap gap-2">
                <span>
                  🤖 Model: <strong>{detail.execution.modelName}</strong>
                </span>
                <span>
                  •{" "}
                  {detail.execution.contextSummary
                    ? "📚 Đã nạp Hồ sơ DN & Tri thức"
                    : "⚠️ Không có Tri thức"}
                </span>
                <span>• {detail.steps.length} bước thực thi</span>
              </div>
              <Link
                href={getResultHrefForSlug(ex.agentSlug)}
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Mở kết quả
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>

            {promptText && (
              <div className="rounded border border-border/60 bg-muted/30 p-2">
                <p className="font-semibold text-foreground">
                  1. Yêu cầu AI nhận được:
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {promptText.slice(0, 320)}
                </p>
              </div>
            )}

            <div className="rounded border border-border/60 bg-muted/30 p-2">
              <p className="mb-1 font-semibold text-foreground">
                2. Nhật ký từng bước AI đã làm:
              </p>
              <ol className="space-y-1">
                {detail.steps.map((st) => (
                  <li
                    key={st.stepOrder}
                    className="flex items-start justify-between gap-2 text-[10px]"
                  >
                    <span>
                      {st.status === "ok" ? "✅" : "❌"}{" "}
                      <strong>
                        {st.toolName ? `Tool: ${st.toolName}` : st.stepType}
                      </strong>{" "}
                      — {st.summary}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {st.durationMs}ms
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            {outputText && (
              <div className="rounded border border-emerald-500/30 bg-emerald-50/40 p-2 dark:bg-emerald-950/20">
                <p className="mb-1 font-semibold text-emerald-700 dark:text-emerald-300">
                  3. Sản phẩm AI xuất ra (soi trực tiếp):
                </p>
                <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-foreground">
                  {outputText}
                </pre>
              </div>
            )}

            {ex.status === "completed" && (
              <div className="space-y-1.5 pt-1 text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                    Đánh giá để AI tự học ({ex.agentName}):
                  </span>
                  {evalState === "PASS" ? (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      👍 Đã lưu Đạt (95đ) vào Bộ nhớ AI
                    </span>
                  ) : evalState === "REVISE" ? (
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      👎 Đã lưu Cần sửa vào Bộ nhớ AI
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={evalState === "saving"}
                        onClick={() =>
                          void submitQuickEval(ex.id, "PASS", ex.agentName)
                        }
                        className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                      >
                        👍 Làm đúng
                      </button>
                      <button
                        type="button"
                        disabled={evalState === "saving"}
                        onClick={() =>
                          setReviseOpenForId((cur) =>
                            cur === ex.id ? null : ex.id,
                          )
                        }
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                      >
                        👎 Chưa đúng
                      </button>
                    </div>
                  )}
                </div>
                {reviseOpenForId === ex.id && !evalState && (
                  <div className="flex items-center gap-1.5 rounded border border-amber-300/60 bg-amber-50/50 p-1.5 dark:border-amber-800 dark:bg-amber-950/30">
                    <input
                      type="text"
                      value={reviseNoteByExecId[ex.id] ?? ""}
                      onChange={(e) =>
                        setReviseNoteByExecId((prev) => ({
                          ...prev,
                          [ex.id]: e.target.value,
                        }))
                      }
                      placeholder="Nhập lỗi để AI ghi nhớ (vd: Ra lệnh CHO THUÊ không được lấy bài BÁN)..."
                      className="h-7 flex-1 rounded border border-border bg-background px-2 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void submitQuickEval(
                          ex.id,
                          "REVISE",
                          ex.agentName,
                          reviseNoteByExecId[ex.id],
                        )
                      }
                      className="h-7 rounded bg-amber-600 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                    >
                      Gửi góp ý
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">
            Không tải được chi tiết lượt chạy này.
          </p>
        )}
      </div>
    );
  }

  return (
    <Card className="border-blue-200/80 bg-gradient-to-br from-blue-50/50 via-card to-indigo-50/30 dark:border-blue-900/60 dark:from-blue-950/20 dark:via-card dark:to-indigo-950/20">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400">
              <Activity className="h-4 w-4" />
              {data?.isRunning && (
                <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-500 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-blue-600" />
                </span>
              )}
            </div>
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                Phòng Điều Hành Trực Tiếp — Tiến độ 18 AI Agents
                {data?.isRunning ? (
                  <Badge variant="default" className="bg-blue-600 text-white animate-pulse">
                    <Zap className="mr-1 h-3 w-3" />
                    Đang thực thi trực tiếp
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-xs">
                    Chế độ giám sát (tự cập nhật)
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-xs">
                Theo dõi từng bước AI đang chạy, công cụ (Tool) AI vừa gọi và kết quả theo thời gian thực.
              </CardDescription>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPaused((p) => !p)}
              className="h-7 px-2 text-xs"
            >
              {paused ? (
                <>
                  <Play className="mr-1 h-3 w-3" /> Tiếp tục
                </>
              ) : (
                <>
                  <Pause className="mr-1 h-3 w-3" /> Tạm dừng
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fetchLive(true)}
              disabled={refreshing}
              className="h-7 px-2 text-xs"
            >
              <RefreshCw
                className={`mr-1 h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
              />
              Làm mới
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading && !data ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang kết nối luồng tiến độ thực thi AI...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        ) : (
          <>
            {/* 6-Step Live Pipeline Tracker */}
            {run ? (
              <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/80 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">
                      Dây chuyền Auto-Pilot gần nhất (#{run.id.slice(0, 8)})
                    </span>
                    <Badge
                      variant={
                        run.status === "completed"
                          ? "success"
                          : run.status === "running"
                            ? "default"
                            : "warning"
                      }
                    >
                      {run.status === "running"
                        ? "Đang chạy"
                        : run.status === "completed"
                          ? "Hoàn tất"
                          : "Hoàn tất 1 phần"}
                    </Badge>
                    <span className="text-muted-foreground">
                      {formatRelativeTime(run.startedAt)}
                    </span>
                  </div>
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    Tiến độ: {progressPct}% ({completedStagesCount}/{PIPELINE_STAGES.length} bước)
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      run.status === "running"
                        ? "bg-gradient-to-r from-blue-500 via-indigo-500 to-emerald-500 animate-pulse"
                        : "bg-emerald-500"
                    }`}
                    style={{ width: `${Math.max(run.status === "running" ? 12 : 0, progressPct)}%` }}
                  />
                </div>

                {/* 6 Stage Cards */}
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
                  {PIPELINE_STAGES.map((stage) => {
                    const log = stepLogMap.get(stage.key);
                    const isCurrentRunning =
                      run.status === "running" && run.currentStep === stage.key && !log;
                    const status = log?.status ?? (isCurrentRunning ? "running" : "pending");

                    return (
                      <Link
                        key={stage.key}
                        href={stage.href}
                        className={`group rounded-lg border p-2.5 transition-all hover:shadow-sm ${
                          status === "running"
                            ? "border-blue-500 bg-blue-50/80 ring-2 ring-blue-500/20 dark:bg-blue-950/40"
                            : status === "completed"
                              ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                              : status === "failed"
                                ? "border-red-300 bg-red-50/60 dark:border-red-900/60 dark:bg-red-950/30"
                                : "border-border/70 bg-muted/20"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[11px] font-semibold">
                            {stage.label}
                          </span>
                          {status === "running" ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600" />
                          ) : status === "completed" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : status === "failed" ? (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                          ) : (
                            <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          )}
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                          {stage.agentLabel}
                          {log?.durationMs ? ` • ${formatDuration(log.durationMs)}` : ""}
                        </p>
                        {log?.message ? (
                          <p
                            className="mt-1 line-clamp-2 text-[10px] leading-tight text-foreground/80"
                            title={log.message}
                          >
                            {log.message}
                          </p>
                        ) : (
                          <p className="mt-1 text-[10px] italic text-muted-foreground">
                            {status === "running"
                              ? "AI đang suy luận & gọi tool..."
                              : "Chờ đến lượt"}
                          </p>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                Chưa có chu kỳ Auto-Pilot nào chạy gần đây. Bấm{" "}
                <Link href="/automation" className="font-medium text-primary underline">
                  Chạy Auto-Pilot hôm nay (1 chạm)
                </Link>{" "}
                để xem 18 AI Agents phối hợp theo thời gian thực.
              </div>
            )}

            {/* Real-time Agent Execution Feed / AI -> AI Flow Diagram */}
            {!compact && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Cpu className="h-3.5 w-3.5" />
                    Sơ đồ luồng AI → AI ({data?.recentExecutions.length ?? 0} lượt chạy)
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setViewMode("diagram")}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                          viewMode === "diagram"
                            ? "bg-background text-primary shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <GitBranch className="h-3 w-3" />
                        Sơ đồ AI → AI
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("list")}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                          viewMode === "list"
                            ? "bg-background text-primary shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <List className="h-3 w-3" />
                        Danh sách
                      </button>
                    </div>
                    <Link
                      href="/execution-logs"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Nhật ký
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>
                </div>

                {data && data.recentExecutions.length > 0 ? (
                  viewMode === "diagram" ? (
                    <div className="space-y-3">
                      {executionChains.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {executionChains.slice(0, 5).map((chain, idx) => {
                            const isActiveChain = idx === selectedChainIdx;
                            const firstEx = chain[0];
                            return (
                              <button
                                key={firstEx?.id ?? idx}
                                type="button"
                                onClick={() => {
                                  setSelectedChainIdx(idx);
                                  setExpandedExecId(null);
                                }}
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                                  isActiveChain
                                    ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {idx === 0 ? "Luồng mới nhất" : `Luồng #${idx + 1}`} ({chain.length} AI)
                                {firstEx ? ` • ${formatRelativeTime(firstEx.startedAt)}` : ""}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Horizontal Interactive AI -> AI Diagram */}
                      <div className="overflow-x-auto rounded-2xl border border-indigo-200/70 bg-gradient-to-br from-slate-50 via-background to-indigo-50/40 p-4 dark:border-indigo-900/50 dark:from-slate-950/60 dark:via-background dark:to-indigo-950/30">
                        <div className="flex min-w-max items-stretch gap-1.5">
                          {activeChain.map((ex, idx) => {
                            const isSelected = expandedExecId === ex.id;
                            const nextEx = activeChain[idx + 1];
                            const matchingHandoff = nextEx
                              ? (data.handoffs ?? []).find(
                                  (h) =>
                                    h.fromSlug === ex.agentSlug &&
                                    h.toSlug === nextEx.agentSlug,
                                )
                              : undefined;
                            return (
                              <React.Fragment key={ex.id}>
                                <button
                                  type="button"
                                  onClick={() => void selectDiagramNode(ex.id)}
                                  className={`group flex w-60 shrink-0 flex-col justify-between rounded-2xl border p-3.5 text-left transition-all ${
                                    isSelected
                                      ? "border-primary bg-primary/[0.04] ring-2 ring-primary/35 shadow-md -translate-y-0.5"
                                      : ex.status === "running"
                                        ? "border-blue-500 bg-blue-50/80 ring-2 ring-blue-500/25 shadow-sm dark:bg-blue-950/35"
                                        : ex.status === "failed"
                                          ? "border-red-300 bg-red-50/70 hover:border-red-400 dark:border-red-900 dark:bg-red-950/25"
                                          : "border-border/90 bg-card hover:border-primary/50 hover:shadow-md hover:-translate-y-0.5"
                                  }`}
                                >
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                                        Bước {idx + 1}
                                      </span>
                                      {ex.status === "running" ? (
                                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600">
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                          Đang chạy
                                        </span>
                                      ) : ex.status === "completed" ? (
                                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                      ) : (
                                        <XCircle className="h-4 w-4 text-red-600" />
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2.5">
                                      <div className="shrink-0 overflow-hidden rounded-xl border border-border/70 bg-muted/40 p-0.5">
                                        <AgentCharacterAvatar
                                          slug={ex.agentSlug}
                                          name={ex.agentName}
                                          size={40}
                                        />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-xs font-bold text-foreground">
                                          {ex.agentName}
                                        </p>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                          <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                                            {ex.department}
                                          </Badge>
                                          {ex.toolsUsed.length > 0 && (
                                            <span className="inline-flex items-center gap-0.5 rounded bg-indigo-50 px-1 py-0.5 text-[9px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                              <Wrench className="h-2.5 w-2.5" />
                                              {ex.toolsUsed.length}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                                      {ex.status === "failed"
                                        ? ex.errorMessage || "Thực thi thất bại"
                                        : ex.decisionSummary ||
                                          (ex.status === "running"
                                            ? "Đang xử lý yêu cầu..."
                                            : "Hoàn tất tác vụ")}
                                    </p>
                                  </div>

                                  <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2 text-[10px]">
                                    <span className="text-muted-foreground">
                                      {formatDuration(ex.durationMs)}
                                      {ex.totalTokens > 0
                                        ? ` • ${ex.totalTokens.toLocaleString("vi-VN")}t`
                                        : ""}
                                    </span>
                                    <span className="rounded bg-primary/10 px-1.5 py-0.5 font-semibold text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                                      {isSelected ? "Đang soi" : "🔍 Soi X-Ray"}
                                    </span>
                                  </div>
                                </button>

                                {nextEx && (
                                  <div className="flex shrink-0 flex-col items-center justify-center px-1">
                                    <div className="flex items-center">
                                      <div className="h-[2px] w-5 bg-gradient-to-r from-border to-primary/70" />
                                      <ArrowRight className="h-4 w-4 text-primary" />
                                    </div>
                                    <span className="mt-1 rounded-full border border-border/70 bg-background px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground shadow-2xs">
                                      {matchingHandoff
                                        ? matchingHandoff.type === "approve"
                                          ? "Duyệt"
                                          : matchingHandoff.type === "revise"
                                            ? "Sửa lại"
                                            : "Chuyển tiếp"
                                        : "Chuyển tiếp"}
                                    </span>
                                  </div>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>

                      {/* Selected Node Dedicated X-Ray Panel */}
                      {(() => {
                        const selectedExec = activeChain.find(
                          (e) => e.id === expandedExecId,
                        );
                        if (!selectedExec) {
                          return (
                            <p className="text-center text-[11px] text-muted-foreground">
                              💡 Bấm vào từng ô AI trong sơ đồ phía trên để soi X-Ray riêng (prompt, tool đã gọi và kết quả).
                            </p>
                          );
                        }
                        return (
                          <div className="rounded-xl border border-primary/40 bg-background p-3 shadow-sm">
                            <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/70 pb-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-primary">
                                  🔍 Soi X-Ray: {selectedExec.agentName}
                                </span>
                                <Badge variant="outline" className="text-[10px]">
                                  {selectedExec.department}
                                </Badge>
                              </div>
                              <button
                                type="button"
                                onClick={() => setExpandedExecId(null)}
                                className="text-[11px] text-muted-foreground hover:text-foreground"
                              >
                                Đóng X-Ray ✕
                              </button>
                            </div>
                            {renderXRayDetails(selectedExec)}
                          </div>
                        );
                      })()}
                    </div>
                  ) : (
                    <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                      {data.recentExecutions.slice(0, 8).map((ex) => {
                        const isOpen = expandedExecId === ex.id;
                        return (
                          <div
                            key={ex.id}
                            className="rounded-lg border border-border/70 bg-background/90 px-3 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {ex.status === "running" ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                                  ) : ex.status === "completed" ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5 text-red-600" />
                                  )}
                                  <span className="font-semibold text-foreground">
                                    {ex.agentName}
                                  </span>
                                  <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                                    {ex.department}
                                  </Badge>
                                  <span className="text-[11px] text-muted-foreground">
                                    {formatRelativeTime(ex.startedAt)}
                                  </span>
                                  {ex.toolsUsed.length > 0 && (
                                    <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                      <Wrench className="h-2.5 w-2.5" />
                                      {ex.toolsUsed.join(", ")}
                                    </span>
                                  )}
                                </div>
                                <p className="line-clamp-1 text-[11px] text-muted-foreground">
                                  {ex.status === "failed"
                                    ? ex.errorMessage || "Thực thi thất bại."
                                    : ex.decisionSummary ||
                                      (ex.status === "running"
                                        ? "Đang xử lý yêu cầu và tổng hợp kết quả..."
                                        : "Hoàn tất tác vụ.")}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                                <span>{formatDuration(ex.durationMs)}</span>
                                {ex.totalTokens > 0 && (
                                  <span>{ex.totalTokens.toLocaleString("vi-VN")} tok</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void toggleXRay(ex.id)}
                                  className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-semibold text-primary hover:bg-primary/20"
                                >
                                  {isOpen ? "Ẩn X-Ray" : "🔍 Soi X-Ray"}
                                </button>
                                <Link
                                  href={getResultHrefForSlug(ex.agentSlug)}
                                  className="font-medium text-primary hover:underline"
                                >
                                  Kết quả
                                </Link>
                              </div>
                            </div>

                            {isOpen && (
                              <div className="mt-2.5 border-t border-border/70 pt-2.5">
                                {renderXRayDetails(ex)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Chưa có lượt chạy AI Agent nào được ghi nhận.
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
