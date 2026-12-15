"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Bot,
  Building2,
  Copy,
  LayoutGrid,
  Loader2,
  Network,
  PauseCircle,
  PlayCircle,
  Search,
  Settings2,
  Sparkles,
  TerminalSquare,
  Trash2,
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
import { Input, Label } from "@/components/ui/input";
import {
  SUPPORTED_AI_PROVIDERS,
  type AIProviderName,
} from "@/config/ai-providers";
import {
  AgentCharacterAvatar,
  AIProviderLogo,
  ALL_AVATAR_OPTIONS,
  getRecommendedAiForAgent,
  type RecommendedAiSpec,
} from "./agent-character-avatar";
import type { UserBusinessOverview } from "@/modules/workspaces/repository";
import { AIVirtualOffice3D } from "./ai-virtual-office-3d";
import type { OfficeSystemStats } from "./office-3d/system-rooms";
import {
  LiveMissionControl,
  type LiveAgentCardTelemetry,
  type LiveHandoffEventClient,
} from "./live-mission-control";

export interface WorkforceAgentItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  department: string;
  role: string;
  objective: string;
  activePromptVersion: number;
  modelProvider: string;
  modelName: string;
  inputSchemaKey: string;
  outputSchemaKey: string;
  knowledgeSourceIds: string[];
  allowedTools: string[];
  maxTokenBudget: number;
  maxCostBudgetUsd: number;
  status: string;
}

export interface WorkforceKnowledgeBaseOption {
  id: string;
  name: string;
  category: string;
  documentCount: number;
}

export interface AgentWorkStat {
  totalRuns: number;
  completedRuns: number;
  failedRuns: number;
  totalTokens: number;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastDecisionSummary: string | null;
}

function getAgentWorkspaceRoute(slug: string): { href: string; label: string } {
  switch (slug) {
    case "market-researcher":
      return { href: "/market-research", label: "Xem nghiên cứu" };
    case "trend-hunter":
      return { href: "/trend-explorer", label: "Xem xu hướng" };
    case "idea-generator":
      return { href: "/idea-center", label: "Xem ý tưởng" };
    case "seo-specialist":
      return { href: "/seo-center", label: "Xem SEO Center" };
    case "content-writer":
    case "copywriter":
    case "video-creator":
    case "content-critic":
    case "quality-assurance":
      return { href: "/content-studio", label: "Xem Content Studio" };
    case "facebook-manager":
    case "tiktok-manager":
    case "website-manager":
      return { href: "/social-accounts", label: "Xem kênh kết nối" };
    case "lead-generation":
      return { href: "/leads", label: "Xem Leads" };
    case "sales-assistant":
    case "customer-care":
      return { href: "/crm", label: "Xem CRM" };
    case "data-analyst":
    case "growth-optimizer":
      return { href: "/analytics", label: "Xem báo cáo" };
    default:
      return { href: "/execution-logs", label: "Xem nhật ký" };
  }
}

interface AIWorkforcePanelProps {
  workspaceId: string;
  workspaces?: Array<{ id: string; name: string; roleName: string }>;
  businesses?: UserBusinessOverview[];
  currentUser?: { name: string; email: string; roleName: string };
  canManageAgents: boolean;
  canExecuteAgents?: boolean;
  canManageMembers?: boolean;
  agents: WorkforceAgentItem[];
  configuredProviders?: string[];
  envConfiguredProviders?: string[];
  workStatsByAgentId?: Record<string, AgentWorkStat>;
  knowledgeBases: WorkforceKnowledgeBaseOption[];
  availableTools: Array<{ name: string; description: string }>;
  systemStats?: OfficeSystemStats;
}

export function AIWorkforcePanel({
  workspaceId,
  workspaces = [],
  businesses = [],
  currentUser,
  canManageAgents,
  canExecuteAgents = true,
  canManageMembers = false,
  agents,
  configuredProviders = [],
  envConfiguredProviders = [],
  workStatsByAgentId = {},
  knowledgeBases,
  availableTools,
  systemStats,
}: AIWorkforcePanelProps) {
  const router = useRouter();

  const [search, setSearch] = React.useState("");
  const [departmentFilter, setDepartmentFilter] = React.useState("ALL");
  const [viewMode, setViewMode] = React.useState<
    "office3d" | "orgchart" | "grid"
  >("office3d");
  const [seeding, setSeeding] = React.useState(false);
  const [busyAgentId, setBusyAgentId] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(
    null,
  );
  const [editingAgentId, setEditingAgentId] = React.useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [liveActiveSlugs, setLiveActiveSlugs] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [liveAgentsBySlug, setLiveAgentsBySlug] = React.useState<
    Record<string, LiveAgentCardTelemetry>
  >({});
  const [liveHandoffs, setLiveHandoffs] = React.useState<
    LiveHandoffEventClient[]
  >([]);
  const [latestSummaryBySlug, setLatestSummaryBySlug] = React.useState<
    Record<string, { summary: string; durationMs: number; status: string }>
  >({});
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  // Tick every 1 second while any agent is actively running so elapsed timers update smoothly on each AI card
  React.useEffect(() => {
    if (liveActiveSlugs.size === 0) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [liveActiveSlugs.size]);

  const handleLiveStateChange = React.useCallback(
    (state: {
      activeAgentSlugs: string[];
      liveAgentsBySlug: Record<string, LiveAgentCardTelemetry>;
      handoffs: LiveHandoffEventClient[];
      recentExecutions: Array<{
        agentSlug: string;
        status: string;
        decisionSummary: string | null;
        errorMessage: string | null;
        durationMs: number;
      }>;
      isRunning: boolean;
    }) => {
      setLiveActiveSlugs(new Set(state.activeAgentSlugs));
      setLiveAgentsBySlug(state.liveAgentsBySlug);
      setLiveHandoffs(state.handoffs ?? []);
      const summaryMap: Record<
        string,
        { summary: string; durationMs: number; status: string }
      > = {};
      for (const ex of state.recentExecutions) {
        if (!summaryMap[ex.agentSlug]) {
          summaryMap[ex.agentSlug] = {
            summary:
              ex.status === "failed"
                ? ex.errorMessage || "Lỗi thực thi"
                : ex.decisionSummary || "Đã hoàn tất",
            durationMs: ex.durationMs,
            status: ex.status,
          };
        }
      }
      setLatestSummaryBySlug(summaryMap);
      setNowMs(Date.now());
    },
    [],
  );

  // Per-agent customizable avatar map (persisted in localStorage per workspace)
  const avatarStorageKey = `amos:agent-avatars:${workspaceId}`;
  const [customAvatars, setCustomAvatars] = React.useState<
    Record<string, string>
  >({});

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(avatarStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        if (parsed && typeof parsed === "object") {
          setCustomAvatars(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [avatarStorageKey]);

  function handleChangeAgentAvatar(agentId: string, presetId: string) {
    setCustomAvatars((prev) => {
      const next = { ...prev };
      if (!presetId) {
        delete next[agentId];
      } else {
        next[agentId] = presetId;
      }
      try {
        window.localStorage.setItem(avatarStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  // Edit drawer state
  const [editProvider, setEditProvider] =
    React.useState<AIProviderName>("mock");
  const [editModel, setEditModel] = React.useState("");
  const [editTokenBudget, setEditTokenBudget] = React.useState(8000);
  const [editCostBudget, setEditCostBudget] = React.useState(0.25);
  const [editKbIds, setEditKbIds] = React.useState<string[]>([]);
  const [editTools, setEditTools] = React.useState<string[]>([]);

  const departments = React.useMemo(
    () => Array.from(new Set(agents.map((a) => a.department))).sort(),
    [agents],
  );

  const filteredAgents = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((a) => {
      if (departmentFilter !== "ALL" && a.department !== departmentFilter) {
        return false;
      }
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.department.toLowerCase().includes(q)
      );
    });
  }, [agents, departmentFilter, search]);

  const activeCount = agents.filter((a) => a.status === "active").length;

  const editFormRef = React.useRef<HTMLDivElement | null>(null);
  const [discoveredModelsByProvider, setDiscoveredModelsByProvider] =
    React.useState<
      Record<string, Array<{ id: string; suitability: string }>>
    >({});
  const [loadingModelsFor, setLoadingModelsFor] = React.useState<string | null>(
    null,
  );

  const loadModelsForProvider = React.useCallback(
    async (provider: AIProviderName) => {
      if (provider === "mock" || discoveredModelsByProvider[provider]) return;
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
            models?: Array<{ id: string; suitability: string }>;
          };
        } | null;
        if (res.ok && Array.isArray(json?.data?.models)) {
          setDiscoveredModelsByProvider((prev) => ({
            ...prev,
            [provider]: json.data!.models!,
          }));
        }
      } catch {
        // Non-fatal: keep fallback input
      } finally {
        setLoadingModelsFor((cur) => (cur === provider ? null : cur));
      }
    },
    [discoveredModelsByProvider, workspaceId],
  );

  function openEdit(
    agent: WorkforceAgentItem,
    recommendedOverride?: RecommendedAiSpec,
  ) {
    const nextProvider = (recommendedOverride?.provider ??
      agent.modelProvider) as AIProviderName;
    setEditingAgentId(agent.id);
    setEditProvider(nextProvider);
    setEditModel(recommendedOverride?.modelName ?? agent.modelName);
    setEditTokenBudget(agent.maxTokenBudget);
    setEditCostBudget(Number(agent.maxCostBudgetUsd.toFixed(4)));
    setEditKbIds([...agent.knowledgeSourceIds]);
    setEditTools([...agent.allowedTools]);
    setFeedback(null);
    void loadModelsForProvider(nextProvider);
    setTimeout(() => {
      editFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  }

  async function handleSwitchAllToGemini() {
    setSeeding(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/bulk-provider`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            modelProvider: "gemini",
            modelName: "gemini-flash-latest",
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: { updatedCount?: number };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: json?.error?.message ?? "Không thể chuyển các AI sang Gemini.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Đã chuyển toàn bộ ${json?.data?.updatedCount ?? agents.length} AI Agents sang Google Gemini (gemini-flash-latest).`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        text: "Lỗi kết nối khi cập nhật hàng loạt AI Agents.",
      });
    } finally {
      setSeeding(false);
    }
  }

  async function handleSeed18Agents() {
    setSeeding(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/seed-defaults`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { createdCount: number; skippedCount: number };
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể khởi tạo 18 AI Agent.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Đã khởi tạo mới ${json.data?.createdCount ?? 0} Agent (bỏ qua ${json.data?.skippedCount ?? 0} Agent đã có).`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setSeeding(false);
    }
  }

  async function handleDeleteClone(agent: WorkforceAgentItem) {
    setBusyAgentId(agent.id);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agent.id}`,
        { method: "DELETE" },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể xóa AI Agent bản sao.",
        });
        return;
      }
      setConfirmDeleteId(null);
      if (editingAgentId === agent.id) setEditingAgentId(null);
      setFeedback({
        type: "success",
        text: `Đã xóa bản sao "${agent.name}".`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleToggleStatus(agent: WorkforceAgentItem) {
    setBusyAgentId(agent.id);
    setFeedback(null);
    const nextStatus = agent.status === "active" ? "paused" : "active";
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agent.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể đổi trạng thái Agent.",
        });
        return;
      }
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleCloneAgent(agent: WorkforceAgentItem) {
    setBusyAgentId(agent.id);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agent.id}/clone`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể nhân bản Agent.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Đã nhân bản "${agent.name}" thành công.`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAgentId) return;
    setBusyAgentId(editingAgentId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${editingAgentId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            modelProvider: editProvider,
            modelName: editModel,
            maxTokenBudget: editTokenBudget,
            maxCostBudgetUsd: editCostBudget,
            knowledgeSourceIds: editKbIds,
            allowedTools: editTools,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Cập nhật cấu hình Agent thất bại.",
        });
        return;
      }
      setEditingAgentId(null);
      setFeedback({
        type: "success",
        text: "Đã lưu cấu hình Model, Tools và Kho tri thức cho Agent.",
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyAgentId(null);
    }
  }

  const [showLiveDrawer, setShowLiveDrawer] = React.useState(false);

  if (viewMode === "office3d") {
    return (
      <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
        {/* Background silent LiveMissionControl Drawer (always polls live telemetry!) */}
        <div
          className={
            showLiveDrawer
              ? "fixed inset-y-12 right-3 z-50 w-[95vw] max-w-6xl overflow-y-auto rounded-2xl border border-indigo-400/50 bg-background/98 p-5 shadow-2xl backdrop-blur-md"
              : "hidden"
          }
        >
          <div className="mb-3 flex items-center justify-between border-b border-border pb-2">
            <span className="text-sm font-bold">
              Tiến độ 18 AI Agents (Thời gian thực)
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowLiveDrawer(false)}
            >
              Đóng ✕
            </Button>
          </div>
          <LiveMissionControl
            workspaceId={workspaceId}
            onLiveStateChange={handleLiveStateChange}
          />
        </div>

        <AIVirtualOffice3D
          workspaceId={workspaceId}
          workspaces={workspaces}
          businesses={businesses}
          currentUser={currentUser}
          canExecuteAgents={canExecuteAgents}
          canManageMembers={canManageMembers}
          agents={agents}
          customAvatars={customAvatars}
          liveActiveSlugs={liveActiveSlugs}
          liveAgentsBySlug={liveAgentsBySlug}
          liveHandoffs={liveHandoffs}
          systemStats={systemStats}
          onToggleLiveDrawer={() => setShowLiveDrawer((v) => !v)}
          onOpenAgentManager={() => setViewMode("orgchart")}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4 lg:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Đội ngũ AI Workforce ({agents.length} Agent)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý 18 AI Marketing Agent chuyên môn hóa: cấu hình model, bật/tắt,
            nhân bản, cấp quyền tool và gán Kho tri thức doanh nghiệp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageAgents && (
            <Button
              type="button"
              onClick={handleSeed18Agents}
              disabled={seeding}
            >
              {seeding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Khởi tạo 18 AI Agent mặc định
            </Button>
          )}
          <Link
            href="/agent-playground"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            <TerminalSquare className="h-4 w-4" />
            Mở Playground
          </Link>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tổng số AI Agent</CardDescription>
            <CardTitle className="text-2xl">{agents.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Đang hoạt động / Tạm dừng</CardDescription>
            <CardTitle className="text-2xl">
              {activeCount} / {agents.length - activeCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Kho tri thức khả dụng</CardDescription>
            <CardTitle className="text-2xl">{knowledgeBases.length}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Live Mission Control — Real-time AI Progress & Pipeline */}
      <LiveMissionControl
        workspaceId={workspaceId}
        onLiveStateChange={handleLiveStateChange}
      />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Tìm theo tên, vai trò, phòng ban..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Lọc theo phòng ban"
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          className="h-9 rounded-lg border border-border bg-card px-3 text-sm"
        >
          <option value="ALL">Tất cả phòng ban ({agents.length})</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        {canManageAgents && agents.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={seeding}
            onClick={() => void handleSwitchAllToGemini()}
            className="h-9 border-blue-300 bg-blue-50/70 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
          >
            {seeding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Tất cả AI → Gemini
          </Button>
        )}
        <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("office3d")}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
          >
            <Building2 className="h-3.5 w-3.5" />
            Về Văn phòng 3D
          </button>
          <button
            type="button"
            onClick={() => setViewMode("orgchart")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "orgchart"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            Sơ đồ phòng ban
          </button>
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "grid"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Lưới tổng hợp
          </button>
        </div>
      </div>

      {/* Inline Edit Drawer */}
      <div ref={editFormRef} />
      {editingAgentId && canManageAgents && (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle className="text-base">
              Cấu hình Agent:{" "}
              {agents.find((a) => a.id === editingAgentId)?.name}
            </CardTitle>
            <CardDescription>
              Đổi nhà cung cấp model, hạn mức token/chi phí, tool allowlist và
              gán Kho tri thức cho Agent.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <Label>Model Provider</Label>
                  <select
                    value={editProvider}
                    onChange={(e) => {
                      const next = e.target.value as AIProviderName;
                      setEditProvider(next);
                      const def = SUPPORTED_AI_PROVIDERS.find(
                        (p) => p.provider === next,
                      );
                      if (def) setEditModel(def.defaultModel);
                      void loadModelsForProvider(next);
                    }}
                    className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                  >
                    {SUPPORTED_AI_PROVIDERS.map((p) => (
                      <option key={p.provider} value={p.provider}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="flex items-center justify-between">
                    <span>Phiên bản Model</span>
                    {loadingModelsFor === editProvider && (
                      <span className="text-[10px] font-normal text-muted-foreground">
                        Đang đọc từ key...
                      </span>
                    )}
                  </Label>
                  {(() => {
                    const liveModels =
                      discoveredModelsByProvider[editProvider] ?? [];
                    const fallbackPresets =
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
                              { id: "gpt-4o-mini", suitability: "Nhanh, tiết kiệm" },
                              { id: "gpt-4o", suitability: "Mạnh mẽ" },
                            ]
                          : editProvider === "anthropic"
                            ? [
                                { id: "claude-3-5-sonnet-latest", suitability: "Chiến lược & Viết" },
                                { id: "claude-3-5-haiku-latest", suitability: "Nhanh" },
                              ]
                            : [{ id: "mock-marketing-v1", suitability: "Mock test" }];
                    const options =
                      liveModels.length > 0 ? liveModels : fallbackPresets;
                    const hasCurrent = options.some((o) => o.id === editModel);
                    return (
                      <select
                        value={editModel}
                        onChange={(e) => setEditModel(e.target.value)}
                        className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                      >
                        {!hasCurrent && editModel && (
                          <option value={editModel}>{editModel}</option>
                        )}
                        {options.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id} — {m.suitability}
                          </option>
                        ))}
                      </select>
                    );
                  })()}
                </div>
                <div className="space-y-1">
                  <Label>Max Token Budget</Label>
                  <Input
                    type="number"
                    min={100}
                    max={200000}
                    value={editTokenBudget}
                    onChange={(e) => setEditTokenBudget(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max Cost Budget ($)</Label>
                  <Input
                    type="number"
                    step="0.05"
                    min={0}
                    max={10}
                    value={editCostBudget}
                    onChange={(e) => setEditCostBudget(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Allowed Tools</Label>
                <div className="flex flex-wrap gap-2">
                  {availableTools.map((t) => {
                    const checked = editTools.includes(t.name);
                    return (
                      <button
                        key={t.name}
                        type="button"
                        onClick={() =>
                          setEditTools((prev) =>
                            prev.includes(t.name)
                              ? prev.filter((x) => x !== t.name)
                              : [...prev, t.name],
                          )
                        }
                        className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono text-xs ${
                          checked
                            ? "border-primary bg-accent font-medium text-accent-foreground"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Gán Kho tri thức (Knowledge Bases)</Label>
                {knowledgeBases.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Chưa có Kho tri thức nào. Hãy tạo trong mục{" "}
                    <Link
                      href="/knowledge-base"
                      className="text-primary underline"
                    >
                      Kho tri thức
                    </Link>
                    .
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {knowledgeBases.map((kb) => {
                      const checked = editKbIds.includes(kb.id);
                      return (
                        <button
                          key={kb.id}
                          type="button"
                          onClick={() =>
                            setEditKbIds((prev) =>
                              prev.includes(kb.id)
                                ? prev.filter((x) => x !== kb.id)
                                : [...prev, kb.id],
                            )
                          }
                          className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs ${
                            checked
                              ? "border-primary bg-accent font-medium text-accent-foreground"
                              : "border-border bg-background text-muted-foreground"
                          }`}
                        >
                          {kb.name} ({kb.documentCount} tài liệu)
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <Button type="submit" disabled={busyAgentId === editingAgentId}>
                  {busyAgentId === editingAgentId && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Lưu cấu hình
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditingAgentId(null)}
                >
                  Đóng
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Agent Character Cards — Org Chart by Department or Flat Grid */}
      {filteredAgents.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Bot className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
            {agents.length === 0
              ? 'Chưa có AI Agent nào trong workspace. Nhấn "Khởi tạo 18 AI Agent mặc định" để kích hoạt trọn bộ đội ngũ AI Marketing.'
              : "Không tìm thấy Agent phù hợp bộ lọc."}
          </CardContent>
        </Card>
      ) : (() => {
        const renderAgentCard = (
          agent: WorkforceAgentItem,
          isExecutive = false,
        ) => {
          const isBusy = busyAgentId === agent.id;
          const isMock = agent.modelProvider === "mock";
          const recommended = getRecommendedAiForAgent(
            agent.slug,
            agent.department,
          );
          const isRecommendedKeyReady = configuredProviders.includes(
            recommended.provider,
          );
          const hasExactEnvKey =
            isMock && envConfiguredProviders.includes(recommended.provider);
          const fallbackEnvProvider =
            isMock && !hasExactEnvKey ? (envConfiguredProviders[0] ?? null) : null;
          const activeLogoProvider = isMock
            ? recommended.provider
            : agent.modelProvider;
          const liveTelemetry = liveAgentsBySlug[agent.slug] ?? null;
          const isAgentLiveRunning = liveActiveSlugs.has(agent.slug);
          const liveElapsedSec =
            isAgentLiveRunning && liveTelemetry
              ? Math.max(
                  1,
                  Math.floor((nowMs - liveTelemetry.startedAtMs) / 1000),
                )
              : 0;
          const latestRec = latestSummaryBySlug[agent.slug] ?? null;

          return (
            <div
              key={agent.id}
              tabIndex={0}
              className={`group relative flex flex-col items-center rounded-2xl border bg-card p-3.5 text-center shadow-xs transition-all hover:z-50 hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-md focus-within:z-50 focus-within:border-primary/60 ${
                isAgentLiveRunning
                  ? "border-blue-500 bg-gradient-to-b from-blue-50/70 via-card to-indigo-50/40 ring-2 ring-blue-500/40 shadow-lg shadow-blue-500/15 dark:from-blue-950/40 dark:to-indigo-950/20"
                  : isExecutive
                    ? "w-full max-w-[270px] border-amber-400/70 bg-gradient-to-b from-amber-50/40 to-card dark:from-amber-950/20"
                    : "border-border"
              }`}
            >
              {/* Top Status & AI Logo Indicator */}
              <div className="mb-2.5 flex w-full items-center justify-between gap-1">
                {isAgentLiveRunning ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
                    </span>
                    LIVE {liveElapsedSec}s
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      agent.status === "active"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        agent.status === "active"
                          ? "bg-emerald-500"
                          : "bg-amber-500"
                      }`}
                    />
                    {agent.status === "active" ? "Online" : "Tạm dừng"}
                  </span>
                )}

                {isMock ? (
                  hasExactEnvKey ? (
                    <span
                      title={`Đã nối sẵn qua .env (${recommended.providerName})`}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                    >
                      <span>.env</span>
                      <AIProviderLogo
                        provider={recommended.provider}
                        className="h-3.5 w-3.5"
                      />
                    </span>
                  ) : (
                    <span
                      title={
                        fallbackEnvProvider
                          ? `Gợi ý ${recommended.providerName} (đang dự phòng qua .env ${fallbackEnvProvider.toUpperCase()})`
                          : `Chưa nối AI thật — Gợi ý tích hợp ${recommended.providerName} trong .env`
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-dashed border-amber-500/60 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300"
                    >
                      <span>Gợi ý</span>
                      <AIProviderLogo
                        provider={recommended.provider}
                        className="h-3.5 w-3.5"
                      />
                    </span>
                  )
                ) : (
                  <span
                    title={`Đang dùng ${agent.modelProvider}/${agent.modelName}`}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    <AIProviderLogo
                      provider={agent.modelProvider}
                      className="h-3.5 w-3.5"
                    />
                    <span className="uppercase">{agent.modelProvider}</span>
                  </span>
                )}
              </div>

              {/* Lightweight Glossy 3D Robot / Customizable Character Portrait */}
              <div className="relative">
                <AgentCharacterAvatar
                  slug={agent.slug}
                  name={agent.name}
                  size={isExecutive ? 96 : 84}
                  customAvatarId={customAvatars[agent.id]}
                />
                <div className="absolute -bottom-1 -right-1 rounded-full border-2 border-card bg-card shadow-xs">
                  <AIProviderLogo
                    provider={activeLogoProvider}
                    className={`h-5 w-5 ${isMock && !hasExactEnvKey ? "opacity-85" : ""}`}
                  />
                </div>
              </div>

              {/* Compact Identity */}
              <h3 className="mt-2.5 line-clamp-1 text-sm font-semibold text-foreground">
                {agent.name}
              </h3>
              <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                {agent.role}
              </p>

              {/* Live Work Done Counter Pill & Real-Time Activity Strip */}
              {(() => {
                if (isAgentLiveRunning) {
                  const pct = liveTelemetry?.progressPct ?? 45;
                  const statusMsg =
                    liveTelemetry?.statusText || "AI đang suy luận & xử lý...";
                  return (
                    <div className="mt-2 w-full space-y-1.5 rounded-lg border border-blue-200/90 bg-blue-50/80 p-2 text-left dark:border-blue-800/80 dark:bg-blue-950/60">
                      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                        <span className="inline-flex items-center gap-1 truncate">
                          <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin" />
                          {liveTelemetry?.activeTool
                            ? `Tool: ${liveTelemetry.activeTool}`
                            : "Đang xử lý"}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-blue-900/70">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 transition-all duration-500"
                          style={{ width: `${Math.max(12, pct)}%` }}
                        />
                      </div>
                      <p
                        className="line-clamp-2 text-[10px] leading-tight text-blue-900/85 dark:text-blue-200/90"
                        title={statusMsg}
                      >
                        {statusMsg}
                      </p>
                    </div>
                  );
                }
                const stat = workStatsByAgentId[agent.id];
                if (stat && stat.completedRuns > 0) {
                  return (
                    <div className="mt-2 flex w-full flex-col items-center gap-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        ✓ Đã xong {stat.completedRuns} việc
                        {latestRec?.durationMs
                          ? ` • ${(latestRec.durationMs / 1000).toFixed(1)}s`
                          : ""}
                      </span>
                      {latestRec?.summary && (
                        <p
                          className="line-clamp-1 w-full text-[10px] text-muted-foreground"
                          title={latestRec.summary}
                        >
                          {latestRec.summary}
                        </p>
                      )}
                    </div>
                  );
                }
                if (stat && stat.failedRuns > 0) {
                  return (
                    <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-700 dark:text-rose-300">
                      ! {stat.failedRuns} lượt lỗi
                    </span>
                  );
                }
                return (
                  <span className="mt-2 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                    Chưa giao việc
                  </span>
                );
              })()}

              {/* Solid Opaque Hover / Focus Popover Info Card */}
              <div className="pointer-events-none invisible absolute left-1/2 top-full z-50 w-80 -translate-x-1/2 pt-2 text-left opacity-0 transition-all duration-150 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100">
                <div className="rounded-xl border border-border bg-white p-4 text-slate-900 shadow-2xl ring-1 ring-black/10 dark:bg-slate-950 dark:text-slate-100 dark:ring-white/10">
                  <div className="flex items-start gap-3">
                    <AgentCharacterAvatar
                      slug={agent.slug}
                      name={agent.name}
                      size={48}
                      customAvatarId={customAvatars[agent.id]}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">
                        {agent.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {agent.role} • {agent.department}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1 font-mono text-[10px]">
                        <Badge variant="outline">
                          {agent.modelProvider}/{agent.modelName}
                        </Badge>
                        <Badge variant="outline">
                          v{agent.activePromptVersion}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                    {agent.description || agent.objective}
                  </p>

                  <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <BookOpen className="h-3.5 w-3.5 shrink-0" />
                    {agent.knowledgeSourceIds.length} Kho tri thức •{" "}
                    {agent.allowedTools.length} Tools • $
                    {Number(agent.maxCostBudgetUsd.toFixed(4))}
                  </p>

                  {/* Live Work History & Achievements Box */}
                  {(() => {
                    const stat = workStatsByAgentId[agent.id];
                    const dest = getAgentWorkspaceRoute(agent.slug);
                    return (
                      <div className="mt-2.5 rounded-lg border border-border bg-muted/40 p-2.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            Việc đã thực hiện
                          </span>
                          <Link
                            href={dest.href}
                            className="font-medium text-primary hover:underline"
                          >
                            {dest.label} →
                          </Link>
                        </div>
                        {stat && stat.totalRuns > 0 ? (
                          <div className="mt-1 space-y-1">
                            <p className="text-muted-foreground">
                              Hoàn thành:{" "}
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {stat.completedRuns}
                              </strong>{" "}
                              • Lỗi: <strong>{stat.failedRuns}</strong> •{" "}
                              {stat.totalTokens.toLocaleString("vi-VN")} tokens
                            </p>
                            {stat.lastDecisionSummary && (
                              <p className="line-clamp-3 rounded bg-background/80 p-1.5 text-[11px] text-foreground">
                                <strong>Gần nhất:</strong>{" "}
                                {stat.lastDecisionSummary}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="mt-1 text-muted-foreground">
                            Chưa chạy tác vụ nào. Bấm &ldquo;Chạy thử&rdquo; hoặc chạy{" "}
                            <Link
                              href="/automation"
                              className="text-primary underline"
                            >
                              Auto-Pilot
                            </Link>{" "}
                            để giao việc cho Agent này.
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {/* Customizable Avatar Switcher per AI Agent */}
                  <div className="mt-2.5 space-y-1">
                    <label
                      htmlFor={`avatar-select-${agent.id}`}
                      className="block text-[10px] font-medium text-muted-foreground"
                    >
                      Đổi đồ họa nhân vật cho Agent này:
                    </label>
                    <select
                      id={`avatar-select-${agent.id}`}
                      value={customAvatars[agent.id] ?? ""}
                      onChange={(e) =>
                        handleChangeAgentAvatar(agent.id, e.target.value)
                      }
                      className="h-7 w-full rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                    >
                      <option value="">Mặc định riêng của {agent.name}</option>
                      <optgroup label="Robot 3D Dễ Thương (18 mẫu)">
                        {ALL_AVATAR_OPTIONS.filter(
                          (o) => o.group === "robot",
                        ).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Tiên Hiệp HH3D (6 mẫu)">
                        {ALL_AVATAR_OPTIONS.filter(
                          (o) => o.group === "xianxia",
                        ).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {/* Recommended AI Provider Box when Agent is NOT integrated yet */}
                  {isMock && (
                    <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        <AIProviderLogo
                          provider={recommended.provider}
                          className="h-6 w-6 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-amber-900 dark:text-amber-200">
                            Gợi ý tích hợp: {recommended.providerName}
                          </p>
                          <p className="font-mono text-[10px] text-amber-800/80 dark:text-amber-300/80">
                            Model khuyên dùng: {recommended.modelName}
                          </p>
                        </div>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-snug text-amber-900/90 dark:text-amber-200/90">
                        {recommended.reason}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {canManageAgents && (
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => openEdit(agent, recommended)}
                          >
                            <Sparkles className="h-3 w-3" />
                            Gắn {recommended.providerName}
                          </Button>
                        )}
                        {!isRecommendedKeyReady && (
                          <Link
                            href="/agent-playground"
                            className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2 text-[11px] font-medium hover:bg-muted"
                          >
                            Nhập API Key →
                          </Link>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                    <Link
                      href={`/agent-playground?agentId=${encodeURIComponent(agent.id)}`}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      <TerminalSquare className="h-3 w-3" />
                      Chạy thử
                    </Link>

                    {canManageAgents && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          disabled={isBusy}
                          onClick={() => openEdit(agent)}
                        >
                          <Settings2 className="h-3 w-3" />
                          Cấu hình
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-1.5"
                          disabled={isBusy}
                          onClick={() => handleToggleStatus(agent)}
                          title={
                            agent.status === "active" ? "Tạm dừng" : "Kích hoạt"
                          }
                        >
                          {agent.status === "active" ? (
                            <PauseCircle className="h-3.5 w-3.5" />
                          ) : (
                            <PlayCircle className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-1.5"
                          disabled={isBusy}
                          onClick={() => handleCloneAgent(agent)}
                          title="Nhân bản Agent"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        {![
                          "marketing-director",
                          "market-researcher",
                          "trend-hunter",
                          "idea-generator",
                          "content-writer",
                          "seo-specialist",
                          "copywriter",
                          "video-creator",
                          "facebook-manager",
                          "tiktok-manager",
                          "website-manager",
                          "lead-generation",
                          "sales-assistant",
                          "customer-care",
                          "content-critic",
                          "quality-assurance",
                          "data-analyst",
                          "growth-optimizer",
                        ].includes(agent.slug) &&
                          (confirmDeleteId === agent.id ? (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                disabled={isBusy}
                                onClick={() => handleDeleteClone(agent)}
                              >
                                Xác nhận xóa
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-1.5 text-[11px]"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Hủy
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-1.5 text-destructive hover:text-destructive"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(agent.id)}
                              title="Xóa bản sao Agent này"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ))}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        };

        if (viewMode === "grid") {
          return (
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
              {filteredAgents.map((agent) => renderAgentCard(agent))}
            </div>
          );
        }

        // Org Chart View grouped by Executive & 6 Functional Departments
        const executiveAgents = filteredAgents.filter(
          (a) => a.department === "Strategy",
        );

        const ORG_GROUPS: Array<{
          key: string;
          title: string;
          subtitle: string;
          departments: string[];
          accent: string;
        }> = [
          {
            key: "research-ideation",
            title: "Phòng Nghiên cứu & Ý tưởng",
            subtitle: "Phân tích thị trường, săn xu hướng & sinh ý tưởng lọc trùng",
            departments: ["Intelligence", "Ideation"],
            accent: "border-t-sky-500",
          },
          {
            key: "content-seo",
            title: "Phòng Sản xuất Nội dung & SEO",
            subtitle: "Viết bài đa kênh, kịch bản video & tối ưu tìm kiếm SEO",
            departments: ["Production", "SEO"],
            accent: "border-t-rose-500",
          },
          {
            key: "channels",
            title: "Phòng Quản trị Kênh & Phân phối",
            subtitle: "Vận hành Facebook Page, TikTok & Website CMS",
            departments: ["Channels"],
            accent: "border-t-blue-600",
          },
          {
            key: "governance",
            title: "Phòng Kiểm định & Quản trị Chất lượng",
            subtitle: "Phản biện AI Critic & Quality Gate 100 điểm trước phê duyệt",
            departments: ["Governance"],
            accent: "border-t-amber-500",
          },
          {
            key: "crm",
            title: "Phòng Khách hàng & Bán hàng (CRM)",
            subtitle: "Thu hút Lead, chấm điểm, tư vấn bán hàng & CSKH",
            departments: ["Growth/CRM", "Sales/CRM", "Support/CRM"],
            accent: "border-t-emerald-500",
          },
          {
            key: "analytics",
            title: "Phòng Dữ liệu & Tăng trưởng",
            subtitle: "Phân tích hiệu quả kênh, chi phí AI & thử nghiệm tăng trưởng",
            departments: ["Analytics"],
            accent: "border-t-violet-500",
          },
        ];

        const assignedIds = new Set<string>(executiveAgents.map((a) => a.id));
        const populatedGroups = ORG_GROUPS.map((g) => {
          const members = filteredAgents.filter((a) =>
            g.departments.includes(a.department),
          );
          members.forEach((m) => assignedIds.add(m.id));
          return { ...g, members };
        }).filter((g) => g.members.length > 0);

        const otherAgents = filteredAgents.filter((a) => !assignedIds.has(a.id));
        if (otherAgents.length > 0) {
          populatedGroups.push({
            key: "other",
            title: "Phòng ban mở rộng",
            subtitle: "Các AI Agent tùy chỉnh khác trong workspace",
            departments: [],
            accent: "border-t-slate-500",
            members: otherAgents,
          });
        }

        return (
          <div className="space-y-2 pb-44">
            {/* Tier 1: Executive Leadership Node */}
            {executiveAgents.length > 0 && (
              <div className="flex flex-col items-center">
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Ban Điều Hành Chiến Lược (Cấp 1)
                </div>
                <div className="flex flex-wrap justify-center gap-4">
                  {executiveAgents.map((agent) => renderAgentCard(agent, true))}
                </div>

                {/* Org Chart Connector Lines */}
                {populatedGroups.length > 0 && (
                  <div className="flex w-full flex-col items-center">
                    <div className="h-7 w-0.5 bg-border" />
                    <div className="hidden h-0.5 w-4/5 bg-border lg:block" />
                  </div>
                )}
              </div>
            )}

            {/* Tier 2: Functional Department Pods */}
            <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
              {populatedGroups.map((group) => (
                <div
                  key={group.key}
                  className="flex flex-col items-center"
                >
                  {executiveAgents.length > 0 && (
                    <div className="hidden h-5 w-0.5 bg-border lg:block" />
                  )}
                  <div
                    className={`w-full rounded-2xl border border-border border-t-4 bg-muted/25 p-4 ${group.accent}`}
                  >
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-foreground">
                          {group.title}
                        </h2>
                        <p className="text-[11px] text-muted-foreground">
                          {group.subtitle}
                        </p>
                      </div>
                      <Badge variant="secondary" className="shrink-0">
                        {group.members.length} AI
                      </Badge>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {group.members.map((agent) => renderAgentCard(agent))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
      </div>
    </div>
  );
}
