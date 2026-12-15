"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Globe,
  Loader2,
  RefreshCw,
  TerminalSquare,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import {
  getAgentSpecialtyMeta,
  rankModelsForAgentRole,
} from "@/modules/agents/model-recommendation";

interface AgentBrief {
  id: string;
  name: string;
  slug: string;
  department: string;
  role: string;
  modelProvider: string;
  modelName: string;
  status: string;
}

interface AgentFullDetail {
  id: string;
  description?: string;
  objective?: string;
  responsibilities?: string[];
  allowedTools?: string[];
  maxTokenBudget?: number;
  maxCostBudgetUsd?: number;
  activePromptVersion?: number;
  currentPromptVersion?: number;
}

interface AgentExecutionSummaryRow {
  id: string;
  status: string;
  provider?: string;
  modelName?: string;
  decisionSummary: string | null;
  errorMessage: string | null;
  totalTokens?: number;
  estimatedCostUsd?: number;
  durationMs?: number;
  startedAt?: string | null;
  createdAt?: string | null;
}

interface AgentExecutionFullDetail {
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

function formatRelTime(iso?: string | null): string {
  if (!iso) return "Gần đây";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "Gần đây";
  const diff = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diff < 60) return `${diff} giây trước`;
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  return `${Math.floor(diff / 86400)} ngày trước`;
}

function formatReadableOutput(output: Record<string, unknown> | null): string {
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
  if (Array.isArray(output.storyboard) && output.storyboard.length > 0) {
    const scenes = (output.storyboard as Array<Record<string, unknown>>)
      .slice(0, 6)
      .map(
        (s, idx) =>
          `[Cảnh ${idx + 1} • ${Number(s.durationSec ?? 5)}s] ${String(s.dialogue ?? "")}${s.onScreenText ? ` (Chữ nổi: ${String(s.onScreenText)})` : ""}`,
      );
    lines.push(`🎬 Phân cảnh Video:\n${scenes.join("\n")}`);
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
  return lines.join("\n").trim().slice(0, 2200);
}

interface AgentWebLearnedDoc {
  id: string;
  title: string;
  isPersonal: boolean;
  department: string | null;
  trustTier: string;
  confidenceScore: number;
  tags: string[];
  excerpt: string;
  fullContent: string;
  updatedAt: string;
  expiresAt: string | null;
}

interface AgentCurriculumInfo {
  specialtyLabel: string;
  upgradeGoal: string;
  recommendedQuery: string;
  suggestedTopics: string[];
}

interface AgentEvalMemoryRow {
  id: string;
  score: number;
  verdict: string;
  feedback: string;
  createdAt: string;
}

interface OfficeAgentInspectorProps {
  workspaceId: string;
  agent: AgentBrief;
  defaultModuleLabel: string;
  isLiveRunning?: boolean;
  liveStatusText?: string | null;
  onOpenDefaultModule: () => void;
  onOpenPlayground: () => void;
  onClose: () => void;
}

export function OfficeAgentInspector({
  workspaceId,
  agent,
  defaultModuleLabel,
  isLiveRunning = false,
  liveStatusText = null,
  onOpenDefaultModule,
  onOpenPlayground,
  onClose,
}: OfficeAgentInspectorProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = React.useState<"logs" | "learning" | "profile">("logs");
  const [currentProvider, setCurrentProvider] = React.useState(agent.modelProvider);
  const [currentModel, setCurrentModel] = React.useState(agent.modelName);
  const [currentStatus, setCurrentStatus] = React.useState(agent.status);
  const [editProvider, setEditProvider] = React.useState(agent.modelProvider);
  const [editModel, setEditModel] = React.useState(agent.modelName);
  const [discoveredModelsByProvider, setDiscoveredModelsByProvider] =
    React.useState<
      Record<
        string,
        Array<{
          id: string;
          suitability: string;
          usedToday?: number;
          dailyLimit?: number;
          usedByCount?: number;
          usedByNames?: string[];
        }>
      >
    >({});
  const [loadingModelsFor, setLoadingModelsFor] = React.useState<string | null>(null);
  const [savingModel, setSavingModel] = React.useState(false);
  const [saveModelMsg, setSaveModelMsg] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  React.useEffect(() => {
    setCurrentProvider(agent.modelProvider);
    setCurrentModel(agent.modelName);
    setCurrentStatus(agent.status);
    setEditProvider(agent.modelProvider);
    setEditModel(agent.modelName);
    setSaveModelMsg(null);
  }, [agent.id, agent.modelProvider, agent.modelName, agent.status]);

  const loadModelsForProvider = React.useCallback(
    async (provider: string, force = false) => {
      if (provider === "mock" || (!force && discoveredModelsByProvider[provider])) return;
      setLoadingModelsFor(provider);
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/ai-providers/discover-models`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ provider }),
          },
        );
        const json = (await res.json().catch(() => null)) as {
          data?: {
            models?: Array<{
              id: string;
              suitability: string;
              usedToday?: number;
              dailyLimit?: number;
              usedByCount?: number;
              usedByNames?: string[];
            }>;
          };
        } | null;
        if (res.ok && Array.isArray(json?.data?.models)) {
          setDiscoveredModelsByProvider((prev) => ({
            ...prev,
            [provider]: json.data!.models!,
          }));
        }
      } catch {
        // Non-fatal
      } finally {
        setLoadingModelsFor((cur) => (cur === provider ? null : cur));
      }
    },
    [discoveredModelsByProvider, workspaceId],
  );

  React.useEffect(() => {
    if (activeTab === "profile") {
      void loadModelsForProvider(editProvider);
    }
  }, [activeTab, editProvider, loadModelsForProvider]);

  async function handleSaveAgentModel() {
    if (!editModel.trim() || savingModel) return;
    setSavingModel(true);
    setSaveModelMsg(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agent.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            modelProvider: editProvider,
            modelName: editModel.trim(),
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: { agent?: { status: string } };
        error?: { message?: string };
      } | null;
      const updatedAgent = json?.data?.agent;
      if (!res.ok || !updatedAgent) {
        setSaveModelMsg({
          type: "error",
          text: json?.error?.message ?? "Không thể cập nhật model.",
        });
        return;
      }
      setCurrentProvider(editProvider);
      setCurrentModel(editModel.trim());
      setCurrentStatus(updatedAgent.status);
      setSaveModelMsg({
        type: "success",
        text:
          currentStatus === "sleeping" && updatedAgent.status === "active"
            ? `☀️ Đã đánh thức AI & đổi sang ${editProvider}/${editModel.trim()}`
            : `Đã đổi sang ${editProvider}/${editModel.trim()}`,
      });
      void loadModelsForProvider(editProvider, true);
      router.refresh();
    } catch {
      setSaveModelMsg({ type: "error", text: "Lỗi kết nối khi lưu model." });
    } finally {
      setSavingModel(false);
    }
  }
  const [loading, setLoading] = React.useState(true);
  const [detail, setDetail] = React.useState<AgentFullDetail | null>(null);
  const [executions, setExecutions] = React.useState<AgentExecutionSummaryRow[]>([]);
  const [curriculum, setCurriculum] = React.useState<AgentCurriculumInfo | null>(null);
  const [webDocs, setWebDocs] = React.useState<AgentWebLearnedDoc[]>([]);
  const [evalMemories, setEvalMemories] = React.useState<AgentEvalMemoryRow[]>([]);
  const [expandedDocId, setExpandedDocId] = React.useState<string | null>(null);
  const [learnTopic, setLearnTopic] = React.useState("");
  const [learningNow, setLearningNow] = React.useState(false);
  const [learnMsg, setLearnMsg] = React.useState<string | null>(null);
  const [expandedExecId, setExpandedExecId] = React.useState<string | null>(null);
  const [execDetailMap, setExecDetailMap] = React.useState<
    Record<string, AgentExecutionFullDetail>
  >({});
  const [loadingExecId, setLoadingExecId] = React.useState<string | null>(null);
  const [evalByExecId, setEvalByExecId] = React.useState<
    Record<string, "saving" | "PASS" | "REVISE">
  >({});

  const loadAgentData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [agentRes, execRes, learnRes] = await Promise.all([
        fetch(`/api/v1/workspaces/${workspaceId}/agents/${agent.id}`, {
          cache: "no-store",
        }),
        fetch(
          `/api/v1/workspaces/${workspaceId}/agent-executions?agentId=${encodeURIComponent(agent.id)}&limit=8`,
          { cache: "no-store" },
        ),
        fetch(`/api/v1/workspaces/${workspaceId}/agents/${agent.id}/learning`, {
          cache: "no-store",
        }),
      ]);
      if (agentRes.ok) {
        const json = (await agentRes.json()) as {
          data?: { agent?: AgentFullDetail };
        };
        if (json.data?.agent) setDetail(json.data.agent);
      }
      if (execRes.ok) {
        const json = (await execRes.json()) as {
          data?: { items?: AgentExecutionSummaryRow[] };
        };
        if (Array.isArray(json.data?.items)) {
          setExecutions(json.data.items);
        }
      }
      if (learnRes.ok) {
        const json = (await learnRes.json()) as {
          data?: {
            curriculum?: AgentCurriculumInfo;
            webLearnedDocs?: AgentWebLearnedDoc[];
            evaluations?: AgentEvalMemoryRow[];
          };
        };
        if (json.data?.curriculum) {
          setCurriculum(json.data.curriculum);
        }
        if (Array.isArray(json.data?.webLearnedDocs)) {
          setWebDocs(json.data.webLearnedDocs);
        }
        if (Array.isArray(json.data?.evaluations)) {
          setEvalMemories(json.data.evaluations);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [workspaceId, agent.id]);

  async function handleLearnFromWebNow(e: React.FormEvent) {
    e.preventDefault();
    if (learningNow) return;
    setLearningNow(true);
    setLearnMsg(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agent.id}/learning`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: learnTopic.trim() || undefined,
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { articlesCount: number; query: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setLearnMsg(
          `⚠️ ${json.error?.message ?? "Không thể học tin mới từ Internet lúc này."}`,
        );
        return;
      }
      setLearnTopic("");
      setLearnMsg(
        `✅ ${agent.name} vừa học xong ${json.data.articlesCount} tin mới về "${json.data.query}" và lưu vào Bộ nhớ!`,
      );
      await loadAgentData();
    } catch {
      setLearnMsg("⚠️ Lỗi kết nối khi cho AI học từ Internet.");
    } finally {
      setLearningNow(false);
    }
  }

  React.useEffect(() => {
    setExpandedExecId(null);
    setActiveTab("logs");
    void loadAgentData();
  }, [loadAgentData]);

  async function toggleXRay(executionId: string) {
    if (expandedExecId === executionId) {
      setExpandedExecId(null);
      return;
    }
    setExpandedExecId(executionId);
    if (execDetailMap[executionId]) return;
    setLoadingExecId(executionId);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agent-executions/${executionId}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const json = (await res.json()) as { data?: AgentExecutionFullDetail };
        if (json.data) {
          setExecDetailMap((prev) => ({ ...prev, [executionId]: json.data! }));
        }
      }
    } finally {
      setLoadingExecId((cur) => (cur === executionId ? null : cur));
    }
  }

  async function handleQuickEval(executionId: string, verdict: "PASS" | "REVISE") {
    setEvalByExecId((prev) => ({ ...prev, [executionId]: "saving" }));
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agent-executions/${executionId}/evaluate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            score: verdict === "PASS" ? 95 : 45,
            verdict,
            feedback:
              verdict === "PASS"
                ? `Người quản trị xác nhận ${agent.name} làm đúng yêu cầu.`
                : `Người quản trị đánh dấu ${agent.name} cần làm sát mục tiêu hơn ở lượt sau.`,
          }),
        },
      );
      if (res.ok) {
        setEvalByExecId((prev) => ({ ...prev, [executionId]: verdict }));
      }
    } catch {
      setEvalByExecId((prev) => {
        const next = { ...prev };
        delete next[executionId];
        return next;
      });
    }
  }

  return (
    <div className="absolute bottom-16 left-3.5 z-40 flex max-h-[76vh] w-[94vw] max-w-md flex-col overflow-hidden rounded-2xl border border-indigo-400/60 bg-slate-950/95 text-xs text-white shadow-2xl backdrop-blur-md">
      {/* Header */}
      <div className="border-b border-white/10 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-bold text-white">{agent.name}</p>
              <span className="rounded bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                {agent.department}
              </span>
              {currentStatus === "sleeping" && (
                <span className="inline-flex items-center gap-1 rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                  💤 Đang ngủ
                </span>
              )}
              {isLiveRunning && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  Đang làm việc
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-300">{agent.role}</p>
            <p className="mt-0.5 font-mono text-[10px] text-sky-300">
              🤖 {currentProvider}/{currentModel}
              {typeof (detail?.activePromptVersion ?? detail?.currentPromptVersion) ===
              "number"
                ? ` • Prompt v${detail?.activePromptVersion ?? detail?.currentPromptVersion}`
                : ""}
            </p>
            {liveStatusText && (
              <p className="mt-1 text-[10px] text-amber-300">
                ⚡ {liveStatusText}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void loadAgentData()}
              className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              title="Làm mới nhật ký"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Đóng thẻ AI"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={onOpenDefaultModule}
            className="flex-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
          >
            Mở {defaultModuleLabel}
          </button>
          <button
            type="button"
            onClick={onOpenPlayground}
            className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/20"
          >
            <TerminalSquare className="h-3 w-3" />
            Chạy thử
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-white/5 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("logs")}
            className={`rounded-md py-1 text-[10px] font-semibold transition-colors ${
              activeTab === "logs"
                ? "bg-indigo-600 text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            📋 Nhật ký ({executions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("learning")}
            className={`rounded-md py-1 text-[10px] font-semibold transition-colors ${
              activeTab === "learning"
                ? "bg-indigo-600 text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            🌐 Học Web ({webDocs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className={`rounded-md py-1 text-[10px] font-semibold transition-colors ${
              activeTab === "profile"
                ? "bg-indigo-600 text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            🪪 Hồ sơ
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {loading && executions.length === 0 && !detail ? (
          <div className="flex items-center justify-center gap-2 py-8 text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang tải thông tin &amp; nhật ký của {agent.name}...
          </div>
        ) : activeTab === "logs" ? (
          executions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 p-4 text-center text-[11px] text-slate-400">
              {agent.name} chưa có lượt thực hiện nào. Hãy bấm <strong>Chạy thử</strong> hoặc{" "}
              <strong>Ra lệnh Giám đốc</strong> để giao việc cho nhân sự này.
            </div>
          ) : (
            executions.map((ex) => {
              const isOpen = expandedExecId === ex.id;
              const full = execDetailMap[ex.id];
              const promptText =
                full?.execution.inputPayload &&
                typeof full.execution.inputPayload.prompt === "string"
                  ? full.execution.inputPayload.prompt
                  : null;
              const outputText = full
                ? formatReadableOutput(full.execution.outputPayload)
                : "";
              const evalState = evalByExecId[ex.id];
              return (
                <div
                  key={ex.id}
                  className="rounded-xl border border-white/15 bg-white/5 p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        {ex.status === "completed" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-400" />
                        )}
                        <span className="font-semibold text-slate-200">
                          {formatRelTime(ex.startedAt ?? ex.createdAt)}
                        </span>
                        <span className="text-slate-400">
                          • {(Number(ex.durationMs ?? 0) / 1000).toFixed(1)}s
                        </span>
                        {Number(ex.totalTokens ?? 0) > 0 && (
                          <span className="text-slate-400">
                            • {Number(ex.totalTokens ?? 0).toLocaleString("vi-VN")} tok
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-200">
                        {ex.status === "failed"
                          ? ex.errorMessage || "Thực thi thất bại."
                          : ex.decisionSummary || "Hoàn tất tác vụ."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleXRay(ex.id)}
                      className="shrink-0 rounded-md border border-sky-400/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/30"
                    >
                      {isOpen ? "Ẩn X-Ray" : "🔍 Soi X-Ray"}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="mt-2 space-y-2 border-t border-white/10 pt-2 text-[10px]">
                      {loadingExecId === ex.id && !full ? (
                        <p className="flex items-center gap-1.5 text-slate-400">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Đang tải chi tiết từng bước...
                        </p>
                      ) : full ? (
                        <>
                          <div className="flex flex-wrap gap-1.5 text-slate-400">
                            <span>🤖 {full.execution.modelName}</span>
                            <span
                              className={
                                full.execution.contextSummary
                                  ? "text-emerald-300"
                                  : "text-amber-300"
                              }
                            >
                              •{" "}
                              {full.execution.contextSummary
                                ? "📚 Đã nạp Hồ sơ DN & Tri thức"
                                : "⚠️ Không có Tri thức"}
                            </span>
                          </div>

                          {promptText && (
                            <div className="rounded-lg bg-slate-900/90 p-2">
                              <p className="font-bold text-slate-200">
                                1. Lệnh AI nhận được:
                              </p>
                              <p className="mt-0.5 text-slate-300">
                                {promptText.slice(0, 300)}
                              </p>
                            </div>
                          )}

                          <div className="rounded-lg bg-slate-900/90 p-2">
                            <p className="mb-1 font-bold text-sky-300">
                              2. Nhật ký từng bước ({full.steps.length} bước):
                            </p>
                            <ol className="space-y-1 text-slate-300">
                              {full.steps.map((st) => (
                                <li
                                  key={st.stepOrder}
                                  className="flex items-start justify-between gap-2"
                                >
                                  <span>
                                    {st.status === "ok" ? "✅" : "❌"}{" "}
                                    <strong className="text-slate-100">
                                      {st.toolName ? `Tool: ${st.toolName}` : st.stepType}
                                    </strong>{" "}
                                    — {st.summary}
                                  </span>
                                  <span className="shrink-0 text-slate-500">
                                    {st.durationMs}ms
                                  </span>
                                </li>
                              ))}
                            </ol>
                          </div>

                          {outputText && (
                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2">
                              <p className="mb-1 font-bold text-emerald-300">
                                3. Sản phẩm AI tạo ra:
                              </p>
                              <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-100">
                                {outputText}
                              </pre>
                            </div>
                          )}

                          {ex.status === "completed" && (
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-slate-400">
                                Huấn luyện AI tự học:
                              </span>
                              {evalState === "PASS" ? (
                                <span className="font-semibold text-emerald-300">
                                  👍 Đã lưu Đạt (95đ)
                                </span>
                              ) : evalState === "REVISE" ? (
                                <span className="font-semibold text-amber-300">
                                  👎 Đã lưu Cần sửa
                                </span>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={evalState === "saving"}
                                    onClick={() => void handleQuickEval(ex.id, "PASS")}
                                    className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-500/30"
                                  >
                                    👍 Làm đúng
                                  </button>
                                  <button
                                    type="button"
                                    disabled={evalState === "saving"}
                                    onClick={() => void handleQuickEval(ex.id, "REVISE")}
                                    className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200 hover:bg-amber-500/30"
                                  >
                                    👎 Chưa đúng
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="text-slate-400">Không tải được chi tiết.</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : activeTab === "learning" ? (
          <div className="space-y-2.5 text-[11px]">
            {curriculum && (
              <div className="rounded-xl border border-indigo-500/35 bg-indigo-950/35 p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                  🎯 Giáo trình tự học riêng của {agent.name}
                </p>
                <p className="mt-1 font-semibold text-white">
                  {curriculum.specialtyLabel}
                </p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-slate-300">
                  {curriculum.upgradeGoal}
                </p>
                {curriculum.suggestedTopics.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {curriculum.suggestedTopics.map((topic) => (
                      <button
                        key={topic}
                        type="button"
                        disabled={learningNow}
                        onClick={() => setLearnTopic(topic)}
                        className="rounded-md border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 text-left text-[10px] text-indigo-200 transition-colors hover:bg-indigo-500/30"
                        title="Bấm để chọn chủ đề này"
                      >
                        + {topic}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <form
              onSubmit={(e) => void handleLearnFromWebNow(e)}
              className="space-y-1.5 rounded-xl border border-sky-500/35 bg-sky-950/30 p-2.5"
            >
              <p className="flex items-center gap-1.5 font-bold text-sky-300">
                <Globe className="h-3.5 w-3.5" />
                Cho {agent.name} tự học chuyên môn trên Internet
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={learnTopic}
                  onChange={(e) => setLearnTopic(e.target.value)}
                  disabled={learningNow}
                  placeholder={
                    curriculum?.recommendedQuery
                      ? `Mặc định: ${curriculum.recommendedQuery}`
                      : "Chủ đề (để trống = tự học đúng chuyên môn AI này)"
                  }
                  className="h-8 min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900 px-2.5 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
                <button
                  type="submit"
                  disabled={learningNow}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {learningNow ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Globe className="h-3 w-3" />
                  )}
                  {learningNow ? "Đang học..." : "Học ngay"}
                </button>
              </div>
              {learnMsg && (
                <p className="text-[10px] text-emerald-300">{learnMsg}</p>
              )}
            </form>

            {webDocs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 p-4 text-center text-[11px] text-slate-400">
                {agent.name} chưa có bản tin chuyên môn riêng nào. Bấm{" "}
                <strong>Học ngay</strong> ở trên để AI tự nghiên cứu đúng lĩnh
                vực <strong>{curriculum?.specialtyLabel ?? agent.role}</strong>{" "}
                và lưu vào bộ nhớ riêng!
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Kiến thức chuyên môn riêng AI này đã học ({webDocs.length})
                </p>
                {webDocs.map((doc) => {
                  const isDocOpen = expandedDocId === doc.id;
                  return (
                    <div
                      key={doc.id}
                      className="rounded-xl border border-white/15 bg-white/5 p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-white">{doc.title}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                            <span>{formatRelTime(doc.updatedAt)}</span>
                            <span>• Tin cậy {doc.confidenceScore}%</span>
                            {doc.isPersonal && (
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-300">
                                Riêng AI này
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDocId((cur) =>
                              cur === doc.id ? null : doc.id,
                            )
                          }
                          className="shrink-0 rounded border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/20"
                        >
                          {isDocOpen ? "Thu gọn" : "Đọc chi tiết"}
                        </button>
                      </div>
                      <pre className="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-wrap font-sans text-[10px] leading-relaxed text-slate-300">
                        {isDocOpen ? doc.fullContent : doc.excerpt}
                      </pre>
                    </div>
                  );
                })}
              </div>
            )}

            {evalMemories.length > 0 && (
              <div className="space-y-1.5 border-t border-white/10 pt-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  🧠 Kinh nghiệm học từ đánh giá của bạn ({evalMemories.length})
                </p>
                {evalMemories.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[10px]"
                  >
                    <span
                      className={
                        ev.verdict === "PASS"
                          ? "font-bold text-emerald-300"
                          : "font-bold text-amber-300"
                      }
                    >
                      [{ev.verdict} {ev.score}đ]
                    </span>{" "}
                    <span className="text-slate-200">{ev.feedback}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : detail ? (
          <div className="space-y-2.5 text-[11px]">
            <div className="rounded-xl border border-sky-500/30 bg-sky-950/25 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-sky-300">
                  🤖 Đổi Model &amp; Phiên bản AI
                </p>
                {loadingModelsFor === editProvider && (
                  <span className="text-[10px] text-slate-400">
                    Đang đọc từ key...
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <select
                  value={editProvider}
                  onChange={(e) => {
                    const next = e.target.value;
                    setEditProvider(next);
                    const defModel =
                      next === "gemini"
                        ? "gemini-3.5-flash-lite"
                        : next === "openai"
                          ? "gpt-4o-mini"
                          : next === "anthropic"
                            ? "claude-3-5-sonnet-latest"
                            : "mock-marketing-v1";
                    setEditModel(defModel);
                    void loadModelsForProvider(next);
                  }}
                  className="h-8 rounded-lg border border-white/15 bg-slate-900 px-2 text-[11px] text-slate-100"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="mock">Mock (Test)</option>
                </select>
                {(() => {
                  const liveModels = discoveredModelsByProvider[editProvider] ?? [];
                  const fallbackPresets: Array<{
                    id: string;
                    suitability: string;
                    usedToday?: number;
                    dailyLimit?: number;
                    usedByCount?: number;
                    usedByNames?: string[];
                  }> =
                    editProvider === "gemini"
                      ? [
                          { id: "gemini-3.5-flash-lite", suitability: "15 RPM / 500 RPD" },
                          { id: "gemini-3.1-flash-lite", suitability: "15 RPM / 500 RPD" },
                          { id: "gemini-2.5-flash", suitability: "2.5 Flash" },
                          { id: "gemini-flash-latest", suitability: "Flash mới nhất" },
                          { id: "gemini-3-flash-preview", suitability: "3 Flash" },
                        ]
                      : editProvider === "openai"
                        ? [
                            { id: "gpt-4o-mini", suitability: "Nhanh" },
                            { id: "gpt-4o", suitability: "Mạnh mẽ" },
                          ]
                        : editProvider === "anthropic"
                          ? [
                              { id: "claude-3-5-sonnet-latest", suitability: "Sonnet" },
                              { id: "claude-3-5-haiku-latest", suitability: "Haiku" },
                            ]
                          : [{ id: "mock-marketing-v1", suitability: "Mock" }];
                  const rawOptions = liveModels.length > 0 ? liveModels : fallbackPresets;
                  const specialtyMeta = getAgentSpecialtyMeta(agent.slug);
                  const options = rankModelsForAgentRole({
                    agentSlug: agent.slug,
                    provider: editProvider,
                    models: rawOptions,
                  });
                  const hasCurrent = options.some((o) => o.id === editModel);
                  const selectedMeta = options.find((o) => o.id === editModel);
                  const currentMeta = options.find((o) => o.id === currentModel);
                  return (
                    <>
                      <select
                        value={editModel}
                        onChange={(e) => setEditModel(e.target.value)}
                        className="h-8 rounded-lg border border-white/15 bg-slate-900 px-2 text-[11px] text-slate-100"
                      >
                        {!hasCurrent && editModel && (
                          <option value={editModel}>{editModel}</option>
                        )}
                        {options.map((m, idx) => {
                          const exhausted =
                            typeof m.usedToday === "number" &&
                            typeof m.dailyLimit === "number" &&
                            m.usedToday >= m.dailyLimit;
                          const rankBadge = exhausted
                            ? "⛔ Hết lượt • "
                            : idx === 0
                              ? "⭐ Hợp nhất #1 • "
                              : idx === 1
                                ? "👍 Tốt #2 • "
                                : idx === 2
                                  ? "⚡ Dự phòng #3 • "
                                  : "";
                          const quotaLabel =
                            typeof m.usedToday === "number" &&
                            typeof m.dailyLimit === "number"
                              ? `${m.usedToday}/${m.dailyLimit} lượt`
                              : m.suitability;
                          const countLabel =
                            typeof m.usedByCount === "number"
                              ? ` • ${m.usedByCount} AI dùng`
                              : "";
                          return (
                            <option key={m.id} value={m.id}>
                              {rankBadge}{m.id} ({quotaLabel}{countLabel})
                            </option>
                          );
                        })}
                      </select>
                      <div className="col-span-full rounded-lg border border-indigo-400/25 bg-indigo-950/40 px-2.5 py-1.5 text-[10px] text-indigo-200">
                        <span className="font-semibold">{specialtyMeta.label}:</span>{" "}
                        {specialtyMeta.shortHint}
                      </div>
                      {(currentMeta || selectedMeta) && (
                        <div className="col-span-full space-y-1.5 rounded-lg border border-white/10 bg-slate-900/70 p-2 text-[10px]">
                          {currentStatus === "sleeping" && (
                            <p className="font-semibold text-amber-300">
                              💤 AI này đang ngủ do chạm ngưỡng lượt dùng hôm nay. Chọn model khác bên trên rồi bấm Lưu Model để hoạt động lại!
                            </p>
                          )}
                          {currentMeta &&
                            typeof currentMeta.usedToday === "number" &&
                            typeof currentMeta.dailyLimit === "number" && (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-slate-300">
                                  <span>
                                    Mức dùng model hiện tại ({currentModel}):
                                  </span>
                                  <span
                                    className={`font-bold ${
                                      currentMeta.usedToday >= currentMeta.dailyLimit
                                        ? "text-red-300"
                                        : currentMeta.usedToday >=
                                            currentMeta.dailyLimit * 0.8
                                          ? "text-amber-300"
                                          : "text-emerald-300"
                                    }`}
                                  >
                                    {currentMeta.usedToday} / {currentMeta.dailyLimit} lượt hôm nay
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                  <div
                                    className={`h-full rounded-full ${
                                      currentMeta.usedToday >= currentMeta.dailyLimit
                                        ? "bg-red-500"
                                        : currentMeta.usedToday >=
                                            currentMeta.dailyLimit * 0.8
                                          ? "bg-amber-500"
                                          : "bg-emerald-500"
                                    }`}
                                    style={{
                                      width: `${Math.min(
                                        100,
                                        Math.round(
                                          (currentMeta.usedToday /
                                            Math.max(1, currentMeta.dailyLimit)) *
                                            100,
                                        ),
                                      )}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            )}
                          {selectedMeta &&
                            typeof selectedMeta.usedByCount === "number" && (
                              <p className="text-slate-300">
                                👥 Phiên bản <strong className="text-sky-200">{selectedMeta.id}</strong> đang được{" "}
                                <strong className="text-white">{selectedMeta.usedByCount} AI</strong> sử dụng
                                {selectedMeta.usedByNames &&
                                selectedMeta.usedByNames.length > 0
                                  ? `: ${selectedMeta.usedByNames.join(", ")}`
                                  : "."}
                              </p>
                            )}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="flex items-center justify-between gap-2">
                {saveModelMsg ? (
                  <span
                    className={`text-[10px] font-medium ${
                      saveModelMsg.type === "success"
                        ? "text-emerald-300"
                        : "text-red-300"
                    }`}
                  >
                    {saveModelMsg.text}
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-400">
                    Đọc trực tiếp các bản hỗ trợ từ API Key doanh nghiệp
                  </span>
                )}
                <button
                  type="button"
                  disabled={savingModel}
                  onClick={() => void handleSaveAgentModel()}
                  className="shrink-0 rounded-lg bg-sky-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {savingModel ? "Đang lưu..." : "Lưu Model"}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/5 p-2.5">
              <p className="font-bold text-amber-300">🎯 Mục tiêu cốt lõi</p>
              <p className="mt-1 leading-relaxed text-slate-200">
                {detail.objective || detail.description}
              </p>
            </div>

            {(detail.responsibilities ?? []).length > 0 && (
              <div className="rounded-xl border border-white/10 bg-white/5 p-2.5">
                <p className="font-bold text-sky-300">📌 Nhiệm vụ phụ trách</p>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-200">
                  {(detail.responsibilities ?? []).map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-xl border border-white/10 bg-white/5 p-2.5">
              <p className="flex items-center gap-1 font-bold text-emerald-300">
                <Wrench className="h-3 w-3" />
                Công cụ được cấp quyền ({(detail.allowedTools ?? []).length})
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {(detail.allowedTools ?? []).map((tool) => (
                  <span
                    key={tool}
                    className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200"
                  >
                    {tool}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[10px] text-slate-400">
                Hạn mức: {Number(detail.maxTokenBudget ?? 0).toLocaleString("vi-VN")} tokens • tối đa $
                {Number(detail.maxCostBudgetUsd ?? 0)}/lượt
              </p>
            </div>
          </div>
        ) : (
          <p className="text-center text-slate-400">
            Không tải được hồ sơ chi tiết của AI này.
          </p>
        )}
      </div>
    </div>
  );
}
