"use client";

import * as React from "react";
import {
  Activity,
  AlertTriangle,
  Flame,
  Gamepad2,
  Loader2,
  LogOut,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WebsiteCommandSources } from "@/modules/agents/command-runner";
import { signOut } from "@/modules/auth/auth-client";
import type { UserBusinessOverview } from "@/modules/workspaces/repository";
import { OfficeAgentInspector } from "./office-agent-inspector";
import type {
  LiveAgentCardTelemetry,
  LiveHandoffEventClient,
} from "./live-mission-control";
import {
  findRoomKeyForHref,
  getDefaultModuleForAgent,
  getRoomPortalByKey,
  OFFICE_ROOM_PORTALS,
  type OfficeSystemStats,
} from "./office-3d/system-rooms";
import type {
  AgentAnimState,
  AgentFacialExpression,
} from "./rigged-3d-agent";
import dynamic from "next/dynamic";
import type { ThreeOfficeAgentInput } from "./three-office-canvas";

const websiteSourceLabels = {
  sitemap: {
    available: "Đã đọc sitemap",
    homepage_only: "Chỉ có URL từ trang chủ",
    missing_url: "Hồ sơ chưa có URL Website",
    empty: "Chưa tìm thấy URL",
    unavailable: "Không tải được nguồn",
  },
  gsc: {
    gsc_live: "Số liệu trực tiếp · 28 ngày",
    workspace_seo_db: "Từ khóa mục tiêu đã lưu",
    not_connected: "Chưa có dữ liệu GSC hoặc từ khóa đã lưu",
    empty: "GSC chưa có dữ liệu trong 28 ngày",
    unavailable: "Không tải được nguồn",
  },
  news: {
    available: "Đã tìm thấy tin liên quan",
    empty: "Chưa tìm thấy tin liên quan",
    unavailable: "Không tải được nguồn",
  },
} satisfies { [Source in keyof WebsiteCommandSources]: Record<WebsiteCommandSources[Source], string> };

const ThreeOfficeCanvas = dynamic(
  () => import("./three-office-canvas").then((m) => m.ThreeOfficeCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-sky-100 to-slate-200 text-slate-700 dark:from-slate-900 dark:to-slate-950 dark:text-slate-300">
        <Loader2 className="size-8 animate-spin text-indigo-500" />
        <p className="text-sm font-semibold">
          Đang khởi tạo Văn phòng AI 3D WebGL...
        </p>
      </div>
    ),
  },
);

interface OfficeAgentItem {
  id: string;
  name: string;
  slug: string;
  department: string;
  role: string;
  modelProvider: string;
  modelName: string;
  status: string;
}

interface MeetingTurn {
  round: number;
  agentSlug: string;
  agentName: string;
  role: string;
  stance: "propose" | "evidence" | "critique" | "decide";
  summary: string;
  keyPoints: string[];
  durationMs: number;
  status: "completed" | "failed";
}

interface AmbientMission {
  slug: string;
  targetSlug: string;
  emote: string;
  actionLabel: string;
  expiresAtMs: number;
}

const DESK_EMOTES = [
  { icon: "💻", text: "Tập trung" },
  { icon: "💡", text: "Nảy ý tưởng!" },
  { icon: "🤔", text: "Đang phân tích" },
  { icon: "📊", text: "Xem số liệu" },
  { icon: "✨", text: "Sẵn sàng!" },
] as const;

const AMBIENT_TRIPS: Array<{
  targetSlug: string;
  emote: string;
  actionLabel: string;
}> = [
  { targetSlug: "lead-generation", emote: "☕", actionLabel: "Pha cà phê" },
  { targetSlug: "marketing-director", emote: "📋", actionLabel: "Báo cáo Giám đốc" },
  { targetSlug: "content-writer", emote: "💬", actionLabel: "Trao đổi bài viết" },
  { targetSlug: "quality-assurance", emote: "🧐", actionLabel: "Hỏi chuẩn QA" },
  { targetSlug: "growth-optimizer", emote: "📈", actionLabel: "Xem KPI tăng trưởng" },
  { targetSlug: "seo-specialist", emote: "🔍", actionLabel: "Bàn từ khóa SEO" },
];

interface AIVirtualOffice3DProps {
  workspaceId: string;
  workspaces?: Array<{ id: string; name: string; roleName: string }>;
  businesses?: UserBusinessOverview[];
  currentUser?: { name: string; email: string; roleName: string };
  canExecuteAgents?: boolean;
  canManageMembers?: boolean;
  agents: OfficeAgentItem[];
  customAvatars: Record<string, string>;
  liveActiveSlugs: Set<string>;
  liveAgentsBySlug: Record<string, LiveAgentCardTelemetry>;
  liveHandoffs: LiveHandoffEventClient[];
  systemStats?: OfficeSystemStats;
  onForceRefreshLive?: () => void;
  onToggleLiveDrawer?: () => void;
  onOpenAgentManager?: () => void;
}

export function AIVirtualOffice3D({
  workspaceId,
  workspaces = [],
  businesses = [],
  currentUser,
  canExecuteAgents = true,
  canManageMembers = false,
  agents,
  liveActiveSlugs,
  liveAgentsBySlug,
  liveHandoffs,
  systemStats,
  onForceRefreshLive,
  onToggleLiveDrawer,
}: AIVirtualOffice3DProps) {
  const router = useRouter();
  const [switchingWs, setSwitchingWs] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [meetingTopic, setMeetingTopic] = React.useState(
    "Kế hoạch tăng trưởng nội dung & chuyển đổi khách hàng trong 7 ngày tới",
  );
  const [showMeetingPopover, setShowMeetingPopover] = React.useState(false);

  // Director Dynamic Command Center state (always follows the active Business selected in the topbar!)
  const [showCommandModal, setShowCommandModal] = React.useState(false);
  const [directorCommand, setDirectorCommand] = React.useState("");
  const [directorTargetChannel, setDirectorTargetChannel] = React.useState<
    "facebook" | "tiktok" | "website" | "auto"
  >("facebook");
  const [directorExecutionMode, setDirectorExecutionMode] = React.useState<
    "ideas_only" | "auto_draft"
  >("ideas_only");
  const [directorTargetCollection, setDirectorTargetCollection] =
    React.useState<string>("auto");
  const [websiteCmsTables, setWebsiteCmsTables] = React.useState<
    Array<{ name: string; count: number }>
  >([]);
  const [loadingCmsTables, setLoadingCmsTables] = React.useState(false);
  const [seoSuggestionsLoading, setSeoSuggestionsLoading] = React.useState(false);
  const [seoSuggestionsError, setSeoSuggestionsError] = React.useState<string | null>(
    null,
  );
  const [seoSuggestionsData, setSeoSuggestionsData] = React.useState<{
    sources: {
      gscStatus: "gsc_live" | "workspace_seo_db" | "empty";
      gscQueriesCount: number;
      quickWinsCount: number;
      webTrendsCount: number;
      sitemapCount: number;
      usedGoogleSearch: boolean;
    };
    summary: string;
    suggestions: Array<{
      label: string;
      command: string;
      targetCollection: string;
      impact: "high" | "medium";
      reason: string;
    }>;
  } | null>(null);

  React.useEffect(() => {
    setSeoSuggestionsData(null);
    setSeoSuggestionsError(null);
  }, [workspaceId, directorTargetCollection]);

  async function handleScanSeoSuggestions() {
    if (seoSuggestionsLoading) return;
    setSeoSuggestionsLoading(true);
    setSeoSuggestionsError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/seo-suggestions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetCollection: directorTargetCollection,
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: typeof seoSuggestionsData;
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        setSeoSuggestionsError(
          json?.error?.message ?? "Không thể quét gợi ý SEO lúc này.",
        );
        return;
      }
      setSeoSuggestionsData(json.data);
    } catch {
      setSeoSuggestionsError("Lỗi kết nối khi quét GSC & Internet.");
    } finally {
      setSeoSuggestionsLoading(false);
    }
  }

  React.useEffect(() => {
    if (!showCommandModal || directorTargetChannel !== "website") return;
    let active = true;
    setLoadingCmsTables(true);
    fetch(`/api/v1/workspaces/${workspaceId}/integrations`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (json) => {
        if (!active) return;
        const integrations = (
          json as {
            data?: {
              integrations?: Array<{
                id: string;
                platform: string;
                status: string;
              }>;
            };
          } | null
        )?.data?.integrations;
        const cmsInt = integrations?.find(
          (i) => i.platform === "website_cms" && i.status === "active",
        );
        if (!cmsInt) {
          setWebsiteCmsTables([]);
          return;
        }
        const colRes = await fetch(
          `/api/v1/workspaces/${workspaceId}/integrations/${cmsInt.id}/cms-collections`,
          { cache: "no-store" },
        );
        const colJson = (await colRes.json().catch(() => null)) as {
          data?: {
            collections?: Record<string, Array<Record<string, unknown>>>;
          };
        } | null;
        if (!active || !colRes.ok || !colJson?.data?.collections) return;
        const tables = Object.entries(colJson.data.collections).map(
          ([name, rows]) => ({
            name,
            count: Array.isArray(rows) ? rows.length : 0,
          }),
        );
        setWebsiteCmsTables(tables);
      })
      .catch(() => {
        // non-fatal
      })
      .finally(() => {
        if (active) setLoadingCmsTables(false);
      });
    return () => {
      active = false;
    };
  }, [showCommandModal, directorTargetChannel, workspaceId]);

  const activeBusiness = React.useMemo(
    () => businesses.find((b) => b.id === workspaceId) ?? null,
    [businesses, workspaceId],
  );
  const fbAutoReplyActive = Boolean(
    activeBusiness?.channels.facebook.connected &&
      activeBusiness?.channels.facebook.autoReplyEnabled,
  );
  const [fbAutoReplyToast, setFbAutoReplyToast] = React.useState<string | null>(
    null,
  );
  const [fbWarningMsg, setFbWarningMsg] = React.useState<string | null>(null);

  // Automatic background Facebook Messenger Inbox Sync + AI Auto-Reply every 25s
  // when the active Business has `autoReplyEnabled` ON (works out-of-the-box on localhost!).
  React.useEffect(() => {
    if (!fbAutoReplyActive) return;
    let cancelled = false;
    let running = false;

    const runAutoReplySweep = async () => {
      if (cancelled || running) return;
      running = true;
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/integrations/facebook/sync`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          },
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          data?: {
            autoRepliedCount?: number;
            summary?: { messagesImported?: number; inboxWarning?: string | null };
          };
        };
        const warning = json.data?.summary?.inboxWarning ?? null;
        if (!cancelled) {
          setFbWarningMsg(warning);
        }
        const replied = json.data?.autoRepliedCount ?? 0;
        if (replied > 0 && !cancelled) {
          setFbAutoReplyToast(
            `🤖 AI vừa tự động trả lời ${replied} tin nhắn Messenger mới trên Fanpage!`,
          );
          onForceRefreshLive?.();
          window.setTimeout(() => setFbAutoReplyToast(null), 8000);
        }
      } catch {
        // Silent background sweep
      } finally {
        running = false;
      }
    };

    void runAutoReplySweep();
    const timer = window.setInterval(() => void runAutoReplySweep(), 5_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [fbAutoReplyActive, workspaceId, onForceRefreshLive]);
  const [commandRunning, setCommandRunning] = React.useState(false);
  const [commandError, setCommandError] = React.useState<string | null>(null);
  const [evalStatusByExecId, setEvalStatusByExecId] = React.useState<
    Record<string, "saving" | "PASS" | "REVISE">
  >({});
  const [expandedTraceKey, setExpandedTraceKey] = React.useState<string | null>(
    null,
  );
  const [commandResult, setCommandResult] = React.useState<{
    runId?: string;
    status?: "completed" | "paused_sleeping" | "failed";
    pausedStep?: {
      stepIndex: number;
      totalSteps: number;
      agentSlug: string;
      agentName: string;
      reason: string;
    } | null;
    command: string;
    executiveSynthesis?: string;
    websiteSources?: WebsiteCommandSources;
    savedArtifacts?: Array<{
      type: "ideas" | "content" | "report";
      id?: string;
      count?: number;
      title: string;
      roomKey: string;
      href: string;
      label: string;
    }>;
    director: {
      executionId?: string;
      agentName: string;
      status: string;
      summary: string;
      keyPoints: string[];
      delegationPlan?: Array<{ slug: string; name: string; reason: string }>;
      durationMs?: number;
      workLog?: {
        provider: string;
        modelName: string;
        totalTokens: number;
        estimatedCostUsd: number;
        groundingLoaded: boolean;
        toolsUsed: string[];
        steps: Array<{
          stepOrder: number;
          stepType: string;
          toolName: string | null;
          status: string;
          summary: string;
          durationMs: number;
        }>;
        fullOutputText: string;
      };
    } | null;
    delegations: Array<{
      executionId?: string;
      agentSlug: string;
      agentName: string;
      role: string;
      status: "completed" | "failed";
      summary: string;
      keyPoints: string[];
      durationMs: number;
      workLog?: {
        provider: string;
        modelName: string;
        totalTokens: number;
        estimatedCostUsd: number;
        groundingLoaded: boolean;
        toolsUsed: string[];
        steps: Array<{
          stepOrder: number;
          stepType: string;
          toolName: string | null;
          status: string;
          summary: string;
          durationMs: number;
        }>;
        fullOutputText: string;
      };
      savedArtifact?: {
        type: "ideas" | "content";
        id?: string;
        count?: number;
        title: string;
        roomKey: string;
        href: string;
        label: string;
      };
    }>;
  } | null>(null);

  async function handleQuickEvaluate(
    executionId: string,
    verdict: "PASS" | "REVISE",
    agentName: string,
  ) {
    if (!executionId || evalStatusByExecId[executionId] === "saving") return;
    setEvalStatusByExecId((prev) => ({ ...prev, [executionId]: "saving" }));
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
                ? `Người quản trị xác nhận kết quả của ${agentName} đạt chuẩn thực tế, tiếp tục phát huy.`
                : `Người quản trị đánh dấu kết quả của ${agentName} cần cụ thể và sát doanh nghiệp hơn ở lượt sau.`,
          }),
        },
      );
      if (res.ok) {
        setEvalStatusByExecId((prev) => ({ ...prev, [executionId]: verdict }));
      } else {
        setEvalStatusByExecId((prev) => {
          const next = { ...prev };
          delete next[executionId];
          return next;
        });
      }
    } catch {
      setEvalStatusByExecId((prev) => {
        const next = { ...prev };
        delete next[executionId];
        return next;
      });
    }
  }

  const [resumingRunId, setResumingRunId] = React.useState<string | null>(null);
  const resumeInFlight = React.useRef(false);
  const lastAutoResume = React.useRef<string | null>(null);

  const [recentCommandRuns, setRecentCommandRuns] = React.useState<
    Array<{
      runId: string;
      status: "completed" | "paused_sleeping" | "failed";
      command: string;
      targetChannel: string;
      executiveSynthesis?: string;
      websiteSources?: WebsiteCommandSources;
      director: NonNullable<typeof commandResult>["director"];
      delegations: NonNullable<typeof commandResult>["delegations"];
      savedArtifacts: NonNullable<typeof commandResult>["savedArtifacts"];
      updatedAt: string;
    }>
  >([]);

  React.useEffect(() => {
    let cancelled = false;
    async function loadCommandHistory() {
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/agents/command`,
        );
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && json?.success) {
          if (Array.isArray(json.data?.recentRuns)) {
            setRecentCommandRuns(json.data.recentRuns);
          }
          if (json.data?.pausedRun) {
            setCommandResult((prev) => prev ?? json.data.pausedRun);
          }
        }
      } catch {
        // Silent
      }
    }
    void loadCommandHistory();
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const handleResumeCommandRun = React.useCallback(async (runId: string) => {
    if (!runId || !canExecuteAgents || resumeInFlight.current || commandRunning) return;
    resumeInFlight.current = true;
    setResumingRunId(runId);
    setCommandError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/command/${runId}/resume`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ?? "Không thể tiếp tục phiên chạy này.",
        );
      }
      setCommandResult(json.data);
      if (json.data?.runId && json.data?.director) {
        setRecentCommandRuns((prev) => [
          {
            runId: json.data.runId,
            status: json.data.status ?? "completed",
            command: json.data.command,
            targetChannel: prev.find((run) => run.runId === runId)?.targetChannel ?? directorTargetChannel,
            executiveSynthesis: json.data.executiveSynthesis,
            websiteSources: json.data.websiteSources,
            director: json.data.director,
            delegations: json.data.delegations ?? [],
            savedArtifacts: json.data.savedArtifacts ?? [],
            updatedAt: json.data.completedAt ?? new Date().toISOString(),
          },
          ...prev.filter((r) => r.runId !== json.data.runId),
        ].slice(0, 5));
      }
      onForceRefreshLive?.();
    } catch (err) {
      setCommandError(
        err instanceof Error ? err.message : "Lỗi kết nối khi tiếp tục chạy.",
      );
    } finally {
      resumeInFlight.current = false;
      setResumingRunId(null);
    }
  }, [canExecuteAgents, commandRunning, directorTargetChannel, onForceRefreshLive, workspaceId]);

  const pausedRunId = commandResult?.status === "paused_sleeping" ? commandResult.runId : undefined;
  const pausedStepIndex = commandResult?.pausedStep?.stepIndex;

  React.useEffect(() => {
    if (!canExecuteAgents || !pausedRunId || commandRunning || resumingRunId) return;
    const runId = pausedRunId;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function checkReadiness() {
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/agents/command?resumeRunId=${encodeURIComponent(runId)}`,
          { cache: "no-store", signal: controller.signal },
        );
        const result = res.ok ? await res.json() : null;
        const version = result?.data?.readyVersion;
        if (!controller.signal.aborted && typeof version === "string") {
          const key = JSON.stringify([runId, pausedStepIndex, version]);
          if (lastAutoResume.current !== key && !resumeInFlight.current) {
            lastAutoResume.current = key;
            void handleResumeCommandRun(runId);
            return;
          }
        }
      } catch {
        // The next check can recover from a transient network error.
      }
      if (!controller.signal.aborted) timer = setTimeout(checkReadiness, 4000);
    }
    void checkReadiness();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [canExecuteAgents, commandRunning, handleResumeCommandRun, pausedRunId, pausedStepIndex, resumingRunId, workspaceId]);

  async function handleRunDirectorCommand(e: React.FormEvent) {
    e.preventDefault();
    if (!directorCommand.trim() || commandRunning || resumeInFlight.current) return;
    setCommandRunning(true);
    setCommandError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/command`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            command: directorCommand.trim(),
            targetChannel: directorTargetChannel,
            ...(directorTargetChannel === "website" &&
            directorTargetCollection !== "auto"
              ? { targetCollection: directorTargetCollection }
              : {}),
            executionMode: directorExecutionMode,
            maxSpecialists:
              directorTargetChannel === "website"
                ? directorExecutionMode === "ideas_only"
                  ? 3
                  : 4
                : directorTargetChannel === "auto"
                  ? 3
                  : directorExecutionMode === "auto_draft"
                    ? 3
                    : 2,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ?? "Không thể gửi lệnh tới AI Giám đốc.",
        );
      }
      setCommandResult(json.data);
      if (json.data?.runId && json.data?.director) {
        setRecentCommandRuns((prev) => [
          {
            runId: json.data.runId,
            status: json.data.status ?? "completed",
            command: json.data.command,
            targetChannel: directorTargetChannel,
            executiveSynthesis: json.data.executiveSynthesis,
            websiteSources: json.data.websiteSources,
            director: json.data.director,
            delegations: json.data.delegations ?? [],
            savedArtifacts: json.data.savedArtifacts ?? [],
            updatedAt: json.data.completedAt ?? new Date().toISOString(),
          },
          ...prev.filter((r) => r.runId !== json.data.runId),
        ].slice(0, 5));
      }
      onForceRefreshLive?.();
    } catch (err) {
      setCommandError(
        err instanceof Error ? err.message : "Lỗi kết nối tới AI Giám đốc.",
      );
    } finally {
      setCommandRunning(false);
    }
  }
  const [meetingRunning, setMeetingRunning] = React.useState(false);
  const [meetingError, setMeetingError] = React.useState<string | null>(null);
  const [meetingTurns, setMeetingTurns] = React.useState<MeetingTurn[]>([]);
  const [replayIndex, setReplayIndex] = React.useState<number | null>(null);
  const [selectedSlug, setSelectedSlug] = React.useState<string | null>(null);
  const [ambientEnabled, setAmbientEnabled] = React.useState(true);
  const [ambientMissions, setAmbientMissions] = React.useState<
    AmbientMission[]
  >([]);
  const [deskEmotes, setDeskEmotes] = React.useState<
    Record<string, { icon: string; text: string }>
  >({});

  // Integrated In-Office OS Window Drawer state (opens ANY system module inside the 3D office!)
  const [activeRoomKey, setActiveRoomKey] = React.useState<string | null>(null);
  const [activeModuleHref, setActiveModuleHref] = React.useState<string | null>(
    null,
  );
  const [drawerExpanded, setDrawerExpanded] = React.useState(false);
  const [iframeLoading, setIframeLoading] = React.useState(false);
  const [iframeNonce, setIframeNonce] = React.useState(0);

  const openRoomModule = React.useCallback(
    (roomKey: string, specificHref?: string) => {
      const portal = getRoomPortalByKey(roomKey);
      if (!portal) return;
      const targetHref = specificHref ?? portal.modules[0]?.href ?? "/";
      setActiveRoomKey(roomKey);
      setActiveModuleHref(targetHref);
      setIframeLoading(true);
    },
    [],
  );

  const closeOsWindow = React.useCallback(() => {
    setActiveRoomKey(null);
    setActiveModuleHref(null);
    setDrawerExpanded(false);
    router.refresh();
  }, [router]);

  // Auto-open module if redirected from a legacy URL (`/?open=/content-studio`)
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const openPath = params.get("open");
    if (openPath && openPath.startsWith("/") && openPath !== "/") {
      const targetRoom = findRoomKeyForHref(openPath);
      openRoomModule(targetRoom, openPath);
      window.history.replaceState({}, "", "/");
    }
  }, [openRoomModule]);

  async function handleSwitchWorkspace(nextWorkspaceId: string) {
    if (!nextWorkspaceId || nextWorkspaceId === workspaceId) return;
    setSwitchingWs(true);
    try {
      const res = await fetch("/api/v1/workspaces/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: nextWorkspaceId }),
      });
      if (res.ok) {
        closeOsWindow();
        router.refresh();
      }
    } finally {
      setSwitchingWs(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/v1/workspaces/switch", { method: "DELETE" }).catch(
        () => {},
      );
      await signOut();
      router.push("/login");
      router.refresh();
    } catch {
      router.push("/login");
    } finally {
      setSigningOut(false);
    }
  }

  // Close OS Window on ESC key or postMessage from embedded iframe navigating to `/`
  React.useEffect(() => {
    if (!activeModuleHref) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeOsWindow();
    };
    const onMessage = (e: MessageEvent) => {
      if (
        e.origin === window.location.origin &&
        typeof e.data === "object" &&
        e.data !== null &&
        (e.data as { type?: string }).type === "AMOS_CLOSE_OS_WINDOW"
      ) {
        closeOsWindow();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("message", onMessage);
    };
  }, [activeModuleHref, closeOsWindow]);

  const activePortal = activeRoomKey ? getRoomPortalByKey(activeRoomKey) : null;

  const latestHandoff = liveHandoffs[liveHandoffs.length - 1] ?? null;

  // Replay timer for reviewing a completed real 4-agent meeting
  React.useEffect(() => {
    if (replayIndex === null || meetingTurns.length === 0) return;
    const timer = window.setTimeout(() => {
      if (replayIndex + 1 < meetingTurns.length) {
        setReplayIndex(replayIndex + 1);
      } else {
        setReplayIndex(null);
      }
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [replayIndex, meetingTurns.length]);

  // Living Game-Style Ambient Office Simulation (idle AIs visit coffee bar / colleagues in real 3D!)
  React.useEffect(() => {
    if (!ambientEnabled || agents.length === 0) {
      setAmbientMissions([]);
      setDeskEmotes({});
      return;
    }

    const emoteTimer = window.setInterval(() => {
      const next: Record<string, { icon: string; text: string }> = {};
      for (let i = 0; i < 3; i++) {
        const picked = agents[Math.floor(Math.random() * agents.length)];
        const em = DESK_EMOTES[Math.floor(Math.random() * DESK_EMOTES.length)];
        if (picked && em) {
          next[picked.slug] = { icon: em.icon, text: em.text };
        }
      }
      setDeskEmotes(next);
    }, 3500);

    const tripTimer = window.setInterval(() => {
      const now = Date.now();
      setAmbientMissions((prev) => {
        const active = prev.filter((m) => m.expiresAtMs > now);
        if (active.length >= 2) return active;

        const busy = new Set([
          ...Array.from(liveActiveSlugs),
          ...active.map((m) => m.slug),
        ]);
        const pool = agents.filter((a) => !busy.has(a.slug));
        if (pool.length === 0) return active;

        const chosen = pool[Math.floor(Math.random() * pool.length)]!;
        const options = AMBIENT_TRIPS.filter(
          (t) => t.targetSlug !== chosen.slug,
        );
        const trip = options[Math.floor(Math.random() * options.length)]!;
        return [
          ...active,
          {
            slug: chosen.slug,
            targetSlug: trip.targetSlug,
            emote: trip.emote,
            actionLabel: trip.actionLabel,
            expiresAtMs: now + 9000,
          },
        ];
      });
    }, 4500);

    return () => {
      window.clearInterval(emoteTimer);
      window.clearInterval(tripTimer);
    };
  }, [ambientEnabled, agents, liveActiveSlugs]);

  async function handleStartRealMeeting(e: React.FormEvent) {
    e.preventDefault();
    const cleanTopic = meetingTopic.trim();
    if (cleanTopic.length < 4) {
      setMeetingError("Vui lòng nhập chủ đề cuộc họp (tối thiểu 4 ký tự).");
      return;
    }
    setMeetingRunning(true);
    setMeetingError(null);
    setReplayIndex(null);
    onForceRefreshLive?.();

    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/meeting`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic: cleanTopic }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ?? "Không thể tổ chức cuộc họp AI.",
        );
      }
      const turns = (json.data?.turns ?? []) as MeetingTurn[];
      setMeetingTurns(turns);
      if (turns.length > 0) {
        setReplayIndex(0);
      }
      onForceRefreshLive?.();
    } catch (err) {
      setMeetingError(
        err instanceof Error ? err.message : "Lỗi tổ chức cuộc họp AI.",
      );
    } finally {
      setMeetingRunning(false);
    }
  }

  const activeReplayTurn =
    replayIndex !== null ? (meetingTurns[replayIndex] ?? null) : null;
  const isMeetingActiveOnStage = meetingRunning || activeReplayTurn !== null;

  const meetingParticipants = React.useMemo(
    () =>
      new Set([
        "marketing-director",
        "market-researcher",
        "content-critic",
        "growth-optimizer",
      ]),
    [],
  );

  const bySlug = React.useMemo(
    () => new Map(agents.map((a) => [a.slug, a])),
    [agents],
  );

  const threeAgents: ThreeOfficeAgentInput[] = React.useMemo(() => {
    const now = Date.now();
    const freshHandoff =
      latestHandoff && now - latestHandoff.createdAtMs < 25_000
        ? latestHandoff
        : null;

    return agents.map((agent) => {
      const isRunning = liveActiveSlugs.has(agent.slug);
      const isSleeping = agent.status === "sleeping" && !isRunning;
      const telemetry = liveAgentsBySlug[agent.slug];
      const isReplaySpeaker = activeReplayTurn?.agentSlug === agent.slug;
      const isHandoffSender =
        !activeReplayTurn && freshHandoff?.fromSlug === agent.slug;
      const isDebating =
        (isReplaySpeaker && activeReplayTurn?.stance === "critique") ||
        (isHandoffSender && freshHandoff?.type === "debate");
      const isApproving =
        (isReplaySpeaker && activeReplayTurn?.stance === "decide") ||
        (isHandoffSender && freshHandoff?.type === "approve");
      const amb =
        !isSleeping && !isRunning && !isHandoffSender && !isMeetingActiveOnStage
          ? ambientMissions.find(
              (m) => m.slug === agent.slug && m.expiresAtMs > now,
            )
          : undefined;
      const seatedEmote = isSleeping ? undefined : deskEmotes[agent.slug];

      let targetSlug = agent.slug;
      if (isSleeping) {
        targetSlug = agent.slug;
      } else if (isMeetingActiveOnStage && meetingParticipants.has(agent.slug)) {
        targetSlug = "conference-table";
      } else if (isHandoffSender && freshHandoff) {
        targetSlug = freshHandoff.toSlug;
      } else if (amb) {
        targetSlug = amb.targetSlug;
      }

      const animState: AgentAnimState = isSleeping
        ? "sleeping"
        : isDebating
          ? "debating"
          : isApproving
            ? "celebrating"
            : isRunning
              ? "typing"
              : isReplaySpeaker || isHandoffSender
                ? "talking"
                : "idle";

      const expression: AgentFacialExpression = isDebating
        ? "debating"
        : isApproving
          ? "celebrate"
          : isRunning && telemetry?.activeTool
            ? "thinking"
            : isRunning
              ? "focused"
              : isReplaySpeaker || isHandoffSender || Boolean(amb)
                ? "talking"
                : seatedEmote?.icon === "🤔"
                  ? "thinking"
                  : seatedEmote?.icon === "💻"
                    ? "focused"
                    : "happy";

      const bubbleText = isReplaySpeaker
        ? activeReplayTurn!.summary
        : isHandoffSender && freshHandoff
          ? freshHandoff.message
          : isRunning
            ? telemetry?.statusText || "⌨️ Đang xử lý trên máy tính..."
            : "";

      const bubbleBadge = isReplaySpeaker
        ? activeReplayTurn!.stance === "critique"
          ? "🔥 Phản biện"
          : activeReplayTurn!.stance === "decide"
            ? "✅ Chốt KPI"
            : "💡 Đề xuất"
        : isHandoffSender && freshHandoff
          ? freshHandoff.type === "debate"
            ? "🔥 Phản biện"
            : "📋 Bàn giao"
          : `⌨️ LIVE ${telemetry?.progressPct ?? 45}%`;

      const bubbleTone: ThreeOfficeAgentInput["bubbleTone"] = isDebating
        ? "rose"
        : isApproving
          ? "emerald"
          : "blue";

      const emoteBadge = isSleeping
        ? "💤 Đang ngủ"
        : amb
          ? `${amb.emote} ${amb.actionLabel}`
          : seatedEmote
            ? `${seatedEmote.icon} ${seatedEmote.text}`
            : "";

      return {
        id: agent.id,
        slug: agent.slug,
        name: agent.name,
        role: agent.role,
        modelName: agent.modelName,
        animState,
        expression,
        isRunning,
        isSleeping,
        isDebating,
        isWalking: targetSlug !== agent.slug,
        bubbleText,
        bubbleBadge,
        bubbleTone,
        emoteBadge,
        targetSlug,
      };
    });
  }, [
    agents,
    liveActiveSlugs,
    liveAgentsBySlug,
    latestHandoff,
    activeReplayTurn,
    isMeetingActiveOnStage,
    meetingParticipants,
    ambientMissions,
    deskEmotes,
  ]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-slate-950">
      {/* Slim 48px Full-Screen Spatial OS Top Bar */}
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-slate-950/95 px-3 text-white backdrop-blur-md">
        {/* Brand + Live KPI Pills */}
        <div className="flex min-w-0 items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={closeOsWindow}
            className="flex shrink-0 items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-white/10"
            title="Về toàn cảnh Văn phòng 3D"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-extrabold text-white shadow-sm">
              AI
            </span>
            <span className="hidden text-xs font-bold tracking-tight sm:inline">
              AI Marketing OS
            </span>
          </button>

          {workspaces.length > 0 && (
            <div className="flex shrink-0 items-center gap-1">
              <select
                aria-label="Chọn doanh nghiệp"
                value={workspaceId}
                disabled={switchingWs}
                onChange={(e) => void handleSwitchWorkspace(e.target.value)}
                className="h-7 max-w-[175px] truncate rounded-lg border border-indigo-400/40 bg-indigo-500/15 px-2 text-[11px] font-semibold text-white focus:outline-none focus:ring-1 focus:ring-indigo-400"
              >
                {workspaces.map((ws) => {
                  const biz = businesses.find((b) => b.id === ws.id);
                  return (
                    <option
                      key={ws.id}
                      value={ws.id}
                      className="bg-slate-900 text-white"
                    >
                      🏢 {biz?.brandName || ws.name}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                onClick={() => openRoomModule("Strategy", "/businesses")}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 text-[10px] font-semibold text-indigo-200 transition-colors hover:border-indigo-400/60 hover:bg-indigo-500/25 hover:text-white"
                title="Quản lý Đa Doanh nghiệp, nhập AI API Key riêng & gắn Page/Website/TikTok"
              >
                <span>🏢</span>
                <span className="hidden md:inline">QL Doanh nghiệp</span>
              </button>
              {fbAutoReplyActive && (
                <button
                  type="button"
                  onClick={() =>
                    fbWarningMsg
                      ? openRoomModule("Channels", "/social-accounts")
                      : openRoomModule("CRM", "/crm")
                  }
                  className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold ${
                    fbWarningMsg
                      ? "border-rose-400/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                      : "border-emerald-400/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  }`}
                  title={
                    fbWarningMsg ||
                    fbAutoReplyToast ||
                    "AI đang tự động quét & trả lời tin nhắn Messenger trên Fanpage mỗi 25 giây"
                  }
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      fbWarningMsg
                        ? "bg-rose-400 animate-ping"
                        : "bg-emerald-400 animate-pulse"
                    }`}
                  />
                  <span className="hidden xl:inline">
                    {fbWarningMsg ? "Lỗi Token FB!" : "Auto-Rep FB"}
                  </span>
                </button>
              )}
            </div>
          )}

          {systemStats && (
            <div className="flex items-center gap-1">
              {[
                { label: "Ý tưởng", value: systemStats.totalIdeas, icon: "💡", room: "Intelligence", href: "/idea-center" },
                { label: "Chờ duyệt", value: systemStats.totalDrafts, icon: "✍️", room: "Content", href: "/content-studio" },
                { label: "Lịch", value: systemStats.scheduledEntries, icon: "📅", room: "Channels", href: "/content-calendar" },
                { label: "Leads", value: systemStats.totalLeads, icon: "🧲", room: "CRM", href: "/leads" },
                { label: "Tri thức", value: systemStats.totalDocuments, icon: "📚", room: "Strategy", href: "/knowledge-base" },
                { label: "24h", value: systemStats.totalExecutions, icon: "⚡", room: "QA", href: "/execution-logs" },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => openRoomModule(item.room, item.href)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-indigo-400/60 hover:bg-indigo-500/20 hover:text-white"
                >
                  <span>{item.icon}</span>
                  <span className="hidden xl:inline text-slate-400">{item.label}</span>
                  <span className="font-bold text-white">{item.value}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Compact Action Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          {canExecuteAgents && (
            <button
              type="button"
              onClick={() => setShowCommandModal((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold text-white transition-colors ${
                commandRunning
                  ? "bg-amber-600 animate-pulse"
                  : "bg-amber-500 text-slate-950 hover:bg-amber-400"
              }`}
              title="Ra lệnh tự do để AI Giám đốc tự phân công nhân sự chuyên môn"
            >
              {commandRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span>🧠</span>
              )}
              <span>{commandRunning ? "Giám đốc đang giao việc..." : "Ra lệnh Giám đốc"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openRoomModule("MediaStudio", "/video-studio")}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-violet-500"
            title="Mở AI Video Studio 9:16 (TikTok & Facebook Reels .MP4)"
          >
            <span>🎬</span>
            <span>Video 9:16</span>
          </button>

          {canExecuteAgents && (
            <button
              type="button"
              onClick={() => setShowMeetingPopover((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                meetingRunning
                  ? "bg-rose-600 text-white animate-pulse"
                  : "bg-indigo-600 text-white hover:bg-indigo-500"
              }`}
            >
              {meetingRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Flame className="h-3.5 w-3.5" />
              )}
              <span>{meetingRunning ? "Đang họp 4 AI..." : "Họp 4 AI"}</span>
            </button>
          )}

          {meetingTurns.length > 0 && !meetingRunning && (
            <button
              type="button"
              onClick={() => setReplayIndex(0)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 text-[11px] font-semibold text-slate-200 hover:bg-white/15"
              title="Phát lại phiên họp"
            >
              <Play className="h-3 w-3" />
              <span className="hidden md:inline">Phát lại</span>
            </button>
          )}

          {onToggleLiveDrawer && (
            <button
              type="button"
              onClick={onToggleLiveDrawer}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/15"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Tiến độ</span>
              {liveActiveSlugs.size > 0 && (
                <span className="rounded-full bg-emerald-500 px-1.5 text-[9px] font-bold text-slate-950">
                  {liveActiveSlugs.size}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setAmbientEnabled((v) => !v)}
            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
              ambientEnabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-white/15 bg-white/5 text-slate-400"
            }`}
            title="Bật/tắt chế độ AI tự di chuyển sống động"
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">
              {ambientEnabled ? "Sống động" : "Tĩnh"}
            </span>
          </button>

          {canManageMembers && (
            <button
              type="button"
              onClick={() => openRoomModule("Strategy", "/settings")}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/15"
              title="Quản lý Tài khoản, Thành viên & Phân quyền RBAC"
            >
              <span>👥</span>
              <span className="hidden lg:inline">Phân quyền</span>
            </button>
          )}

          {currentUser && (
            <span
              className="hidden xl:inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-[11px] text-slate-300"
              title={`${currentUser.name} (${currentUser.email}) — ${currentUser.roleName}`}
            >
              <span className="font-semibold text-white">
                {currentUser.name.split(" ").slice(-1)[0]}
              </span>
              <span className="rounded bg-indigo-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                {currentUser.roleName}
              </span>
            </span>
          )}

          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-rose-600/80 hover:text-white"
            title="Đăng xuất"
            aria-label="Đăng xuất"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Floating Director Dynamic Command Center Modal */}
      {fbAutoReplyToast && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl border border-emerald-400/50 bg-slate-950/95 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 shadow-2xl backdrop-blur-md">
          <span>{fbAutoReplyToast}</span>
          <button
            type="button"
            onClick={() => openRoomModule("CRM", "/crm")}
            className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-500"
          >
            Xem CRM
          </button>
        </div>
      )}

      {showCommandModal && (
        <div className="fixed right-3 top-14 z-50 flex max-h-[82vh] w-[95vw] max-w-xl flex-col overflow-hidden rounded-2xl border border-amber-400/60 bg-slate-950/96 text-white shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
            <div>
              <p className="text-xs font-bold text-amber-300">
                🧠 Ra lệnh tự do cho AI Marketing Director
              </p>
              <p className="text-[10px] text-slate-400">
                Giám đốc tự lập kế hoạch và chọn đúng 2–3 nhân sự AI phù hợp để
                thực thi ngay trong Văn phòng 3D.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCommandModal(false)}
              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="overflow-y-auto p-4 space-y-3">
            <form onSubmit={handleRunDirectorCommand} className="space-y-3">
              {activeBusiness && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-950/35 px-2.5 py-2 text-[10px] text-slate-300">
                  <span className="font-bold text-indigo-200">
                    🏢 {activeBusiness.brandName || activeBusiness.name}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      activeBusiness.aiKeys.hasCustomKey
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {activeBusiness.aiKeys.hasCustomKey
                      ? `🔑 ${activeBusiness.aiKeys.activeProviders.map((p) => p.provider.toUpperCase()).join(", ")}`
                      : "⚠️ Chưa có Key riêng"}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      activeBusiness.channels.facebook.connected
                        ? "bg-blue-500/20 text-blue-200"
                        : "bg-white/5 text-slate-400"
                    }`}
                  >
                    📘{" "}
                    {activeBusiness.channels.facebook.connected
                      ? activeBusiness.channels.facebook.displayName
                      : "Chưa gắn Page"}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      activeBusiness.channels.website.connected ||
                      activeBusiness.websiteUrl
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "bg-white/5 text-slate-400"
                    }`}
                  >
                    🌐{" "}
                    {activeBusiness.channels.website.displayName ||
                      activeBusiness.websiteUrl ||
                      "Chưa gắn Web"}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      activeBusiness.channels.tiktok.connected
                        ? "bg-pink-500/20 text-pink-200"
                        : "bg-white/5 text-slate-400"
                    }`}
                  >
                    🎵{" "}
                    {activeBusiness.channels.tiktok.connected
                      ? activeBusiness.channels.tiktok.displayName
                      : "Chưa gắn TikTok"}
                  </span>
                </div>
              )}

              {/* Channel belonging to the active Business */}
              <div className="space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Chọn kênh thực thi của{" "}
                  {activeBusiness?.brandName || "doanh nghiệp đang chọn"}:
                </p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(
                    [
                      {
                        id: "facebook",
                        label: "📘 Facebook Page",
                        sub:
                          activeBusiness?.channels.facebook.displayName ||
                          "Chưa gắn Page",
                      },
                      {
                        id: "tiktok",
                        label: "🎬 TikTok / Reels",
                        sub:
                          activeBusiness?.channels.tiktok.displayName ||
                          "Tạo video 9:16",
                      },
                      {
                        id: "website",
                        label: "🌐 Website & SEO",
                        sub:
                          activeBusiness?.channels.website.displayName ||
                          activeBusiness?.websiteUrl ||
                          "Chưa gắn Web",
                      },
                      {
                        id: "auto",
                        label: "🤖 Đa kênh",
                        sub: "Giám đốc tự chọn",
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={commandRunning}
                      onClick={() => setDirectorTargetChannel(opt.id)}
                      className={`rounded-lg border px-2 py-1.5 text-left transition-colors ${
                        directorTargetChannel === opt.id
                          ? "border-amber-400 bg-amber-500/25 text-amber-200"
                          : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
                      }`}
                    >
                      <div className="text-[11px] font-semibold">
                        {opt.label}
                      </div>
                      <div className="mt-0.5 truncate text-[9px] text-slate-400">
                        {opt.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-300">
                  Quy trình thực thi:
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={commandRunning}
                    onClick={() => setDirectorExecutionMode("ideas_only")}
                    className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      directorExecutionMode === "ideas_only"
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <div className="text-[11px] font-semibold">
                      💡 5 Ý tưởng → Idea Center (Khuyên dùng)
                    </div>
                    <div className="mt-0.5 text-[9px] text-slate-400">
                      Lưu ý tưởng trước, bạn tự chọn bài rồi mới viết ở Studio
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={commandRunning}
                    onClick={() => setDirectorExecutionMode("auto_draft")}
                    className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      directorExecutionMode === "auto_draft"
                        ? "border-amber-400 bg-amber-500/20 text-amber-200"
                        : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <div className="text-[11px] font-semibold">
                      🚀 Viết thẳng bài mẫu → Content Studio
                    </div>
                    <div className="mt-0.5 text-[9px] text-slate-400">
                      {directorTargetChannel === "website"
                        ? "Lập SEO Brief, viết với Website Manager và chấm QA"
                        : "Tự chọn ý tưởng #1 để viết bài, QA & tạo ảnh ngay"}
                    </div>
                  </button>
                </div>
              </div>

              {directorTargetChannel === "website" && (
                <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[10px] text-emerald-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="director-cms-table"
                      className="text-[11px] font-semibold text-emerald-200"
                    >
                      🗂️ Bảng Website đích:
                    </label>
                    <select
                      id="director-cms-table"
                      value={directorTargetCollection}
                      disabled={commandRunning || loadingCmsTables}
                      onChange={(e) =>
                        setDirectorTargetCollection(e.target.value)
                      }
                      className="h-7 min-w-[210px] rounded-md border border-emerald-400/40 bg-slate-900 px-2 text-[11px] text-slate-100"
                    >
                      <option value="auto">
                        🤖 Tự động (AI tự chọn bảng phù hợp)
                      </option>
                      {websiteCmsTables.map((t) => (
                        <option key={t.name} value={t.name}>
                          📋 {t.name} ({t.count} bản ghi hiện có)
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[10px] text-emerald-100/90">
                    {directorTargetCollection === "auto"
                      ? "🌐 AI tự đọc cấu trúc các bảng công khai + Sitemap + GSC để viết bài Blog SEO hoặc tạo dữ liệu đúng bảng phù hợp."
                      : `🎯 Đã khóa bảng đích '${directorTargetCollection}' — AI sẽ bám sát đúng cấu trúc cột của bảng này để tạo bản ghi chuẩn qua Content Studio & Cổng Phê Duyệt.`}
                  </p>

                  <div className="pt-1 border-t border-emerald-400/20 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={seoSuggestionsLoading || commandRunning}
                        onClick={() => void handleScanSeoSuggestions()}
                        className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/50 bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-100 transition hover:bg-sky-500/30 disabled:opacity-50"
                      >
                        {seoSuggestionsLoading ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Đang quét GSC 28 ngày &amp; Internet...
                          </>
                        ) : (
                          "🔍 Quét GSC + Internet → Gợi ý 5 lệnh SEO cho web này"
                        )}
                      </button>
                      {seoSuggestionsData && (
                        <span className="text-[10px] text-sky-200/90">
                          GSC: {seoSuggestionsData.sources.gscQueriesCount} từ khóa ·{" "}
                          {seoSuggestionsData.sources.quickWinsCount} Quick-Win · Web:{" "}
                          {seoSuggestionsData.sources.webTrendsCount}
                          {seoSuggestionsData.sources.usedGoogleSearch
                            ? " · Google Search Live"
                            : ""}
                        </span>
                      )}
                    </div>

                    {seoSuggestionsError && (
                      <p className="text-[11px] text-rose-300">{seoSuggestionsError}</p>
                    )}

                    {seoSuggestionsData && (
                      <div className="space-y-1.5 rounded-md border border-sky-400/30 bg-slate-950/60 p-2">
                        <p className="text-[11px] text-sky-100">
                          💡 {seoSuggestionsData.summary}
                        </p>
                        <div className="grid gap-1.5">
                          {seoSuggestionsData.suggestions.map((sug, idx) => (
                            <button
                              key={`${sug.label}-${idx}`}
                              type="button"
                              disabled={commandRunning}
                              onClick={() => {
                                setDirectorCommand(sug.command);
                                if (
                                  sug.targetCollection &&
                                  (sug.targetCollection === "auto" ||
                                    websiteCmsTables.some(
                                      (t) => t.name === sug.targetCollection,
                                    ))
                                ) {
                                  setDirectorTargetCollection(sug.targetCollection);
                                }
                              }}
                              className="w-full rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-left transition hover:border-sky-400/60 hover:bg-sky-500/15"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className="text-[11px] font-semibold text-white">
                                  {idx + 1}. {sug.label}
                                </span>
                                <div className="flex items-center gap-1">
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                      sug.impact === "high"
                                        ? "bg-amber-500/25 text-amber-200"
                                        : "bg-sky-500/20 text-sky-200"
                                    }`}
                                  >
                                    {sug.impact === "high" ? "Ưu tiên cao" : "Tiềm năng"}
                                  </span>
                                  {sug.targetCollection && sug.targetCollection !== "auto" && (
                                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-medium text-emerald-200">
                                      bảng: {sug.targetCollection}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <p className="mt-0.5 text-[10px] text-slate-300">
                                {sug.reason}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <textarea
                rows={2}
                value={directorCommand}
                onChange={(e) => setDirectorCommand(e.target.value)}
                disabled={commandRunning}
                placeholder={
                  directorTargetChannel === "facebook"
                    ? "VD: Viết bài Facebook chia sẻ nỗi đau khách hàng và kéo inbox tư vấn..."
                    : directorTargetChannel === "tiktok"
                      ? "VD: Lên kịch bản video 9:16 40 giây bóc tách sai lầm phổ biến của khách hàng..."
                      : directorTargetChannel === "website"
                        ? "VD: Viết bài blog SEO cho từ khóa chính HOẶC rà soát GSC & đề xuất cập nhật bài cũ, sản phẩm/dịch vụ, ưu đãi trên Web..."
                        : "Nhập mục tiêu bất kỳ để Giám đốc tự phân bổ đội ngũ..."
                }
                className="w-full rounded-xl border border-white/20 bg-slate-900 px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    {
                      channel: "facebook" as const,
                      text: "Viết bài Facebook bán hàng + CTA nhắn tin tư vấn",
                    },
                    {
                      channel: "tiktok" as const,
                      text: "Lên kịch bản video ngắn 9:16 Hook 3s đầu kéo lượt xem",
                    },
                    {
                      channel: "website" as const,
                      text: "Viết bài chuẩn SEO Website kéo traffic tự nhiên",
                    },
                    {
                      channel: "website" as const,
                      text: "Rà soát GSC & đề xuất cập nhật bài cũ / sản phẩm / ưu đãi trên Web",
                    },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.text}
                    type="button"
                    onClick={() => {
                      setDirectorTargetChannel(preset.channel);
                      setDirectorCommand(preset.text);
                    }}
                    className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/15 hover:text-white"
                  >
                    {preset.text}
                  </button>
                ))}
              </div>
              {(() => {
                const requiredSlugs = new Set<string>(["marketing-director"]);
                if (directorTargetChannel === "website") {
                  requiredSlugs.add("seo-specialist");
                  if (directorExecutionMode === "ideas_only") {
                    requiredSlugs.add("idea-generator");
                  } else {
                    requiredSlugs.add("website-manager");
                  }
                } else if (directorTargetChannel === "facebook") {
                  requiredSlugs.add(
                    directorExecutionMode === "ideas_only"
                      ? "idea-generator"
                      : "facebook-manager",
                  );
                } else if (directorTargetChannel === "tiktok") {
                  requiredSlugs.add(
                    directorExecutionMode === "ideas_only"
                      ? "idea-generator"
                      : "video-creator",
                  );
                } else if (directorExecutionMode === "ideas_only") {
                  requiredSlugs.add("idea-generator");
                }
                const sleepingKeyAgents = agents.filter(
                  (a) => requiredSlugs.has(a.slug) && a.status === "sleeping",
                );
                if (sleepingKeyAgents.length === 0) return null;
                return (
                  <div className="rounded-lg border border-amber-400/50 bg-amber-500/15 p-2.5 text-[11px] text-amber-100 space-y-1.5">
                    <div className="font-semibold text-amber-200">
                      💤 Cảnh báo trước khi chạy: {sleepingKeyAgents.length} AI chủ chốt đang ngủ (model hết lượt hôm nay)
                    </div>
                    <p className="text-[10px] text-amber-100/90">
                      Nếu chạy ngay, tiến trình sẽ tạm dừng khi tới bước của AI đang ngủ. Bạn nên đổi sang model còn lượt trước:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {sleepingKeyAgents.map((sa) => (
                        <button
                          key={sa.id}
                          type="button"
                          onClick={() => {
                            setSelectedSlug(sa.slug);
                            setShowCommandModal(false);
                          }}
                          className="rounded-md border border-amber-300/60 bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-400/35"
                        >
                          🔧 Đổi model {sa.name} ({sa.modelName})
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
              <Button
                type="submit"
                disabled={commandRunning}
                className="w-full bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                {commandRunning ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Giám đốc đang phân công &amp; các AI đang thực thi...
                  </>
                ) : (
                  "🚀 Giao Giám đốc tự điều phối ngay"
                )}
              </Button>
            </form>

            {commandRunning && (
              <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
                <div className="flex items-center gap-2 font-semibold text-amber-200">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang chạy luồng điều phối realtime...
                </div>
                {Object.entries(liveAgentsBySlug).filter(
                  ([, a]) => a.phase !== "idle",
                ).length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-[10px] text-amber-100/90">
                    {Object.entries(liveAgentsBySlug)
                      .filter(([, a]) => a.phase !== "idle")
                      .slice(0, 4)
                      .map(([slug, a]) => {
                        const agentLabel =
                          agents.find((ag) => ag.slug === slug)?.name ?? slug;
                        return (
                          <li key={slug}>
                            • <strong>{agentLabel}</strong>: {a.statusText} (
                            {a.progressPct}%)
                          </li>
                        );
                      })}
                  </ul>
                ) : (
                  <p className="mt-1 text-[10px] text-amber-100/80">
                    Giám đốc đang nạp dữ liệu thật &amp; phân tích yêu cầu...
                  </p>
                )}
              </div>
            )}

            {recentCommandRuns.length > 0 && !commandRunning && (
              <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  📜 Lịch sử lệnh gần đây ({recentCommandRuns.length}) — bấm để xem lại
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {recentCommandRuns.map((run) => (
                    <button
                      key={run.runId}
                      type="button"
                      onClick={() =>
                        setCommandResult({
                          runId: run.runId,
                          status: run.status,
                          command: run.command,
                          executiveSynthesis: run.executiveSynthesis,
                          websiteSources: run.websiteSources,
                          savedArtifacts: run.savedArtifacts,
                          director: run.director,
                          delegations: run.delegations,
                        })
                      }
                      className={`max-w-[240px] truncate rounded-lg border px-2 py-1 text-left text-[10px] transition-colors ${
                        commandResult?.runId === run.runId
                          ? "border-amber-400 bg-amber-500/20 text-amber-200"
                          : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      }`}
                      title={run.command}
                    >
                      {run.status === "completed"
                        ? "✅ "
                        : run.status === "paused_sleeping"
                          ? "⏸️ "
                          : "⚠️ "}
                      {run.command}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {commandError && (
              <p className="flex items-center gap-1.5 text-xs text-rose-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                {commandError}
              </p>
            )}

            {commandResult && (
              <div className="space-y-2.5 border-t border-white/10 pt-3">
                {commandResult.status === "paused_sleeping" &&
                  commandResult.pausedStep && (
                    <div className="rounded-xl border border-amber-400/60 bg-amber-500/15 p-3 text-[11px] text-amber-100">
                      <p className="font-bold text-amber-200">
                        ⏸️ Tạm dừng ở Bước{" "}
                        {commandResult.pausedStep.stepIndex + 1}/
                        {commandResult.pausedStep.totalSteps}:{" "}
                          {commandResult.pausedStep.agentName} đang ngủ
                      </p>
                      <p className="mt-1 text-amber-100/90">
                        {commandResult.pausedStep.reason}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedSlug(commandResult.pausedStep!.agentSlug)
                          }
                          className="rounded-lg border border-amber-300/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/35"
                        >
                          🔧 Mở Hồ sơ {commandResult.pausedStep.agentName}
                        </button>
                        {commandResult.runId && (
                          <button
                            type="button"
                            disabled={resumingRunId === commandResult.runId}
                            onClick={() =>
                              void handleResumeCommandRun(commandResult.runId!)
                            }
                            className="rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                          >
                            {resumingRunId === commandResult.runId
                              ? "⏳ Đang chạy tiếp..."
                              : "▶️ Tiếp tục từ bước này"}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                {commandResult.websiteSources && (
                  <dl className="grid gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-[11px] text-slate-200 sm:grid-cols-3">
                    <div><dt className="font-semibold">Sitemap</dt><dd>{websiteSourceLabels.sitemap[commandResult.websiteSources.sitemap]}</dd></div>
                    <div><dt className="font-semibold">Google Search Console</dt><dd>{websiteSourceLabels.gsc[commandResult.websiteSources.gsc]}</dd></div>
                    <div><dt className="font-semibold">Tin web</dt><dd>{websiteSourceLabels.news[commandResult.websiteSources.news]}</dd></div>
                  </dl>
                )}

                {commandResult.executiveSynthesis &&
                  commandResult.status !== "paused_sleeping" && (
                    <div className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                      commandResult.status === "failed"
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    }`}>
                      ✨ {commandResult.executiveSynthesis}
                    </div>
                  )}

                {commandResult.director && <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-bold text-amber-300">
                      👑 {commandResult.director.agentName} — Kế hoạch tổng thể
                    </p>
                    {commandResult.director.workLog && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTraceKey((k) =>
                            k === "director" ? null : "director",
                          )
                        }
                        className="rounded border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30"
                      >
                        {expandedTraceKey === "director"
                          ? "Ẩn chi tiết"
                          : `🔍 Soi X-Ray (${commandResult.director.workLog.steps.length} bước)`}
                      </button>
                    )}
                  </div>
                  {commandResult.director.workLog && (
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-amber-100/80">
                      <span>🤖 {commandResult.director.workLog.modelName}</span>
                      <span>• 🪙 {commandResult.director.workLog.totalTokens.toLocaleString("vi-VN")} tok</span>
                      <span>
                        •{" "}
                        {commandResult.director.workLog.groundingLoaded
                          ? "📚 Đã đọc Hồ sơ DN & Tri thức"
                          : "⚠️ Chưa có Tri thức"}
                      </span>
                      {commandResult.director.workLog.toolsUsed.length > 0 && (
                        <span>
                          • 🛠️ {commandResult.director.workLog.toolsUsed.join(", ")}
                        </span>
                      )}
                    </div>
                  )}
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-100">
                    {commandResult.director.summary}
                  </p>
                  {commandResult.director.delegationPlan &&
                    commandResult.director.delegationPlan.length > 0 && (
                      <div className="mt-2 rounded-lg border border-amber-400/25 bg-slate-950/50 p-2 text-[10px]">
                        <p className="mb-1 font-bold text-amber-200">
                          🎯 Giám đốc đã phân tích &amp; chọn{" "}
                          {commandResult.director.delegationPlan.length} nhân sự phù hợp:
                        </p>
                        <ul className="space-y-1 text-slate-200">
                          {commandResult.director.delegationPlan.map((dp) => (
                            <li key={dp.slug} className="leading-snug">
                              <span className="font-semibold text-amber-300">
                                • {dp.name}
                              </span>
                              <span className="text-slate-400"> — {dp.reason}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  {expandedTraceKey === "director" &&
                    commandResult.director.workLog && (
                      <div className="mt-2 space-y-2 rounded-lg border border-white/10 bg-slate-950/70 p-2.5 text-[10px]">
                        <p className="font-bold text-amber-300">
                          Nhật ký từng bước Giám đốc đã làm:
                        </p>
                        <ol className="space-y-1 text-slate-300">
                          {commandResult.director.workLog.steps.map((st) => (
                            <li key={st.stepOrder} className="flex items-start justify-between gap-2">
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
                        {commandResult.director.workLog.fullOutputText && (
                          <div className="border-t border-white/10 pt-2">
                            <p className="mb-1 font-bold text-emerald-300">
                              Chi tiết kế hoạch Giám đốc xuất ra:
                            </p>
                            <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-200">
                              {commandResult.director.workLog.fullOutputText}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                </div>}

                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Nhân sự được Giám đốc điều phối ({commandResult.delegations.length} AI)
                  </p>
                  {commandResult.delegations.map((del) => {
                    const mod = getDefaultModuleForAgent(del.agentSlug);
                    const evalState = del.executionId
                      ? evalStatusByExecId[del.executionId]
                      : undefined;
                    const traceKey = `del:${del.agentSlug}`;
                    const isExpanded = expandedTraceKey === traceKey;
                    return (
                      <div
                        key={del.agentSlug}
                        className="rounded-xl border border-white/15 bg-white/5 p-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">
                            {del.status === "completed" ? "✅" : "⚠️"}{" "}
                            {del.agentName}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {del.workLog && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTraceKey((k) =>
                                    k === traceKey ? null : traceKey,
                                  )
                                }
                                className="rounded-md border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/30"
                              >
                                {isExpanded
                                  ? "Ẩn X-Ray"
                                  : `🔍 Soi việc làm (${del.workLog.steps.length} bước)`}
                              </button>
                            )}
                            {del.savedArtifact ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowCommandModal(false);
                                  openRoomModule(
                                    del.savedArtifact!.roomKey as typeof mod.roomKey,
                                    del.savedArtifact!.href,
                                  );
                                }}
                                className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                              >
                                💾 {del.savedArtifact.label}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowCommandModal(false);
                                  openRoomModule(mod.roomKey, mod.href);
                                }}
                                className="rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-500"
                              >
                                Mở {mod.label}
                              </button>
                            )}
                          </div>
                        </div>
                        {del.workLog && (
                          <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                            <span>🤖 {del.workLog.modelName}</span>
                            <span>• ⏱️ {(del.durationMs / 1000).toFixed(1)}s</span>
                            <span>• 🪙 {del.workLog.totalTokens.toLocaleString("vi-VN")} tok</span>
                            <span className={del.workLog.groundingLoaded ? "text-emerald-300" : "text-amber-300"}>
                              • {del.workLog.groundingLoaded ? "📚 Đã đọc Tri thức" : "⚠️ Không có Tri thức"}
                            </span>
                            {del.workLog.toolsUsed.length > 0 && (
                              <span className="text-sky-300">
                                • 🛠️ {del.workLog.toolsUsed.join(", ")}
                              </span>
                            )}
                          </div>
                        )}
                        <p className="mt-1 text-[11px] text-slate-200">
                          {del.summary}
                        </p>
                        {del.keyPoints.length > 0 && !isExpanded && (
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10px] text-slate-300">
                            {del.keyPoints.map((kp, idx) => (
                              <li key={idx}>{kp}</li>
                            ))}
                          </ul>
                        )}
                        {isExpanded && del.workLog && (
                          <div className="mt-2 space-y-2 rounded-lg border border-sky-500/30 bg-slate-950/80 p-2.5 text-[10px]">
                            <div>
                              <p className="mb-1 font-bold text-sky-300">
                                1. Nhật ký từng bước AI đã thực thi:
                              </p>
                              <ol className="space-y-1 text-slate-300">
                                {del.workLog.steps.map((st) => (
                                  <li
                                    key={st.stepOrder}
                                    className="flex items-start justify-between gap-2"
                                  >
                                    <span>
                                      {st.status === "ok" ? "✅" : "❌"}{" "}
                                      <strong className="text-slate-100">
                                        {st.toolName
                                          ? `Tool: ${st.toolName}`
                                          : st.stepType}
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
                            {del.workLog.fullOutputText && (
                              <div className="border-t border-white/10 pt-2">
                                <p className="mb-1 font-bold text-emerald-300">
                                  2. Nội dung sản phẩm AI tạo ra (kiểm tra trực tiếp):
                                </p>
                                <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-100">
                                  {del.workLog.fullOutputText}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}
                        {del.executionId && del.status === "completed" && (
                          <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-1.5 text-[10px] text-slate-400">
                            <span>Huấn luyện AI tự học:</span>
                            {evalState === "PASS" ? (
                              <span className="font-semibold text-emerald-300">
                                👍 Đã ghi nhận Đạt (95đ) vào Bộ nhớ AI
                              </span>
                            ) : evalState === "REVISE" ? (
                              <span className="font-semibold text-amber-300">
                                👎 Đã ghi nhận Cần sửa vào Bộ nhớ AI
                              </span>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={evalState === "saving"}
                                  onClick={() =>
                                    handleQuickEvaluate(
                                      del.executionId!,
                                      "PASS",
                                      del.agentName,
                                    )
                                  }
                                  className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                                >
                                  👍 Đạt
                                </button>
                                <button
                                  type="button"
                                  disabled={evalState === "saving"}
                                  onClick={() =>
                                    handleQuickEvaluate(
                                      del.executionId!,
                                      "REVISE",
                                      del.agentName,
                                    )
                                  }
                                  className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
                                >
                                  👎 Cần sửa
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Compact Floating Popover for Starting a Real 4-Agent War-Room Meeting */}
      {showMeetingPopover && (
        <div className="fixed right-3 top-14 z-50 w-[94vw] max-w-md rounded-2xl border border-indigo-400/50 bg-slate-950/95 p-3.5 text-white shadow-2xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-300">
              🔥 Mở Cuộc Họp Phản Biện (4 AI Thật)
            </span>
            <button
              type="button"
              onClick={() => setShowMeetingPopover(false)}
              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <form
            onSubmit={(e) => {
              setShowMeetingPopover(false);
              void handleStartRealMeeting(e);
            }}
            className="space-y-2.5"
          >
            <Input
              value={meetingTopic}
              onChange={(e) => setMeetingTopic(e.target.value)}
              placeholder="Nhập chủ đề để 4 AI vào phòng họp kính phản biện..."
              className="h-9 border-white/20 bg-slate-900 text-xs text-white"
              disabled={meetingRunning}
            />
            <Button
              type="submit"
              disabled={meetingRunning}
              className="w-full bg-indigo-600 text-xs text-white hover:bg-indigo-500"
            >
              Bắt đầu họp &amp; tranh luận ngay
            </Button>
          </form>
          {meetingError && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-rose-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              {meetingError}
            </p>
          )}
        </div>
      )}

      {/* FULL-SCREEN REAL-TIME WEBGL THREE.JS 3D SPATIAL OS OFFICE */}
      <div className="relative min-h-0 flex-1 w-full">
        <ThreeOfficeCanvas
          agents={threeAgents}
          isMeetingActive={isMeetingActiveOnStage}
          activeRoomKey={activeRoomKey}
          onSelectAgent={(slug) =>
            setSelectedSlug((cur) => (cur === slug ? null : slug))
          }
          onOpenRoom={(roomKey, href) => openRoomModule(roomKey, href)}
        />

        {/* Selected 3D AI Agent Full Profile & X-Ray Execution Log Inspector */}
        {selectedSlug &&
          bySlug.get(selectedSlug) &&
          (() => {
            const agent = bySlug.get(selectedSlug)!;
            const defaultMod = getDefaultModuleForAgent(agent.slug);
            const liveCard = liveAgentsBySlug[agent.slug];
            return (
              <OfficeAgentInspector
                workspaceId={workspaceId}
                agent={agent}
                defaultModuleLabel={defaultMod.label}
                isLiveRunning={Boolean(
                  liveCard &&
                    liveCard.phase !== "completed" &&
                    liveCard.phase !== "failed",
                )}
                liveStatusText={liveCard?.statusText ?? null}
                onOpenDefaultModule={() =>
                  openRoomModule(defaultMod.roomKey, defaultMod.href)
                }
                onOpenPlayground={() =>
                  openRoomModule("Conference", "/agent-playground")
                }
                onClose={() => setSelectedSlug(null)}
              />
            );
          })()}

        {/* Floating Bottom OS Dock — Instant 1-Click Access to Entire System */}
        <div className="absolute bottom-2.5 left-1/2 z-30 flex max-w-[96%] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-2xl border border-white/50 bg-slate-950/85 px-2 py-1.5 shadow-2xl backdrop-blur-md">
          {OFFICE_ROOM_PORTALS.map((portal) => {
            const isActive = activeRoomKey === portal.roomKey;
            return (
              <button
                key={portal.roomKey}
                type="button"
                onClick={() => openRoomModule(portal.roomKey)}
                className={`whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  isActive
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "text-slate-200 hover:bg-white/15 hover:text-white"
                }`}
              >
                {portal.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Integrated In-Office OS Window Drawer (Live Interactive System Modules!) */}
        {activeModuleHref && activePortal && (
          <div
            className={
              drawerExpanded
                ? "fixed inset-3 z-50 flex flex-col overflow-hidden rounded-2xl border border-indigo-400/50 bg-background shadow-2xl"
                : "absolute inset-y-2 left-1/2 z-40 flex w-[96%] max-w-[1400px] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-indigo-400/50 bg-background/98 shadow-2xl backdrop-blur-md lg:w-[88%]"
            }
          >
            {/* OS Window Titlebar + Module Tab Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-950 px-3 py-2 text-white">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-bold text-indigo-300">
                  {activePortal.title}
                </span>
                {activePortal.modules.map((mod) => {
                  const selected = activeModuleHref === mod.href;
                  return (
                    <button
                      key={mod.key + mod.href}
                      type="button"
                      onClick={() => {
                        setActiveModuleHref(mod.href);
                        setIframeLoading(true);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        selected
                          ? "bg-indigo-600 text-white"
                          : "bg-white/10 text-slate-200 hover:bg-white/20"
                      }`}
                    >
                      {mod.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setIframeLoading(true);
                    setIframeNonce((n) => n + 1);
                  }}
                  title="Tải lại module"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerExpanded((v) => !v)}
                  title={
                    drawerExpanded
                      ? "Thu gọn cửa sổ"
                      : "Phóng to toàn màn hình"
                  }
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
                >
                  {drawerExpanded ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={closeOsWindow}
                  title="Đóng cửa sổ (ESC)"
                  className="rounded-lg bg-rose-600/80 p-1.5 text-white hover:bg-rose-500"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Live Embedded Module Frame */}
            <div className="relative flex-1 bg-background">
              {iframeLoading && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background/80 backdrop-blur-xs">
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-xs font-semibold shadow-md">
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                    Đang mở module ngay trong Văn phòng 3D...
                  </div>
                </div>
              )}
              <iframe
                key={`${activeModuleHref}-${iframeNonce}`}
                src={`${activeModuleHref}${activeModuleHref.includes("?") ? "&" : "?"}embed=1`}
                title={activePortal.title}
                onLoad={() => setIframeLoading(false)}
                className="h-full w-full border-0"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
