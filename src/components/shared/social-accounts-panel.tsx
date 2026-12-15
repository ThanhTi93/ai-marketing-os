"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Globe,
  KeyRound,
  Lightbulb,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateTime } from "@/lib/utils";

export interface ChannelGrowthPlanSnapshot {
  generatedAt: string;
  platform: string;
  displayName: string;
  targetUrl: string | null;
  scanStatus: "ok" | "blocked" | "error" | "not_applicable";
  scanTitle: string;
  scanNote: string;
  decisionSummary: string;
  summary: string;
  keyPoints: string[];
  recommendedActions: Array<{
    priority: "high" | "medium" | "low";
    action: string;
    expectedOutcome: string;
  }>;
  confidence: number;
  executionId: string;
  ideasCreated: number;
  experimentsCreated: number;
  savedKnowledgeDocId: string | null;
}

export interface PlatformIntegrationRow {
  id: string;
  platform: string;
  displayName: string;
  accountIdentifier: string;
  endpointUrl: string | null;
  mode: string;
  hasCredentials: boolean;
  credentialHint: string | null;
  scopes: string[];
  status: string;
  healthStatus: string;
  lastHealthCheckAt: string | Date | null;
  lastHealthError: string | null;
  tokenExpiresAt: string | Date | null;
  metadata?: Record<string, unknown>;
  createdAt: string | Date;
}

const PLATFORM_META: Record<string, { label: string; idPlaceholder: string }> = {
  facebook: {
    label: "Facebook Page (Meta Graph)",
    idPlaceholder: "Page ID (VD: 109283746501)",
  },
  tiktok: {
    label: "TikTok Business / Creator",
    idPlaceholder: "Open ID / Handle (VD: @thuonghieu)",
  },
  website_cms: {
    label: "Website CMS (WordPress / API)",
    idPlaceholder: "Domain (VD: blog.doanhnghiep.vn)",
  },
  ga4: {
    label: "Google Analytics 4 (GA4)",
    idPlaceholder: "Property ID (VD: properties/123456789)",
  },
  gsc: {
    label: "Google Search Console (GSC)",
    idPlaceholder: "Site URL (VD: https://doanhnghiep.vn/)",
  },
};

const STATUS_LABEL: Record<string, string> = {
  active: "Đang hoạt động",
  paused: "Tạm dừng",
  disconnected: "Ngắt kết nối",
};

const HEALTH_BADGE: Record<
  string,
  {
    label: string;
    variant: "success" | "warning" | "destructive" | "secondary" | "outline";
  }
> = {
  healthy: { label: "Khỏe mạnh (LIVE)", variant: "success" },
  mock_sandbox: { label: "MOCK_SANDBOX", variant: "secondary" },
  degraded: { label: "Cần kiểm tra / Suy giảm", variant: "warning" },
  expired: { label: "Hết hạn Token", variant: "destructive" },
  disconnected: { label: "Ngắt kết nối", variant: "destructive" },
};

interface SocialAccountsPanelProps {
  workspaceId: string;
  timezone: string;
  canManage: boolean;
  canCheckHealth: boolean;
  canAnalyzeAi?: boolean;
  integrations: PlatformIntegrationRow[];
}

export function SocialAccountsPanel({
  workspaceId,
  timezone,
  canManage,
  canCheckHealth,
  canAnalyzeAi = false,
  integrations: initialIntegrations,
}: SocialAccountsPanelProps) {
  const router = useRouter();
  const [items, setItems] = React.useState(initialIntegrations);
  const [platform, setPlatform] = React.useState<
    "facebook" | "tiktok" | "website_cms" | "ga4" | "gsc"
  >("facebook");
  const [mode, setMode] = React.useState<"mock_sandbox" | "live">("mock_sandbox");
  const [displayName, setDisplayName] = React.useState("");
  const [accountIdentifier, setAccountIdentifier] = React.useState("");
  const [publicUrl, setPublicUrl] = React.useState("");
  const [autoAnalyzeOnCreate, setAutoAnalyzeOnCreate] = React.useState(true);
  const [endpointUrl, setEndpointUrl] = React.useState("");
  const [accessToken, setAccessToken] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [appPassword, setAppPassword] = React.useState("");
  const [refreshToken, setRefreshToken] = React.useState("");
  const [clientId, setClientId] = React.useState("");
  const [clientSecret, setClientSecret] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [analyzingId, setAnalyzingId] = React.useState<string | null>(null);

  // Inline edit / token rotation state
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editMode, setEditMode] = React.useState<"mock_sandbox" | "live">("live");
  const [editEndpointUrl, setEditEndpointUrl] = React.useState("");
  const [editAccessToken, setEditAccessToken] = React.useState("");
  const [editUsername, setEditUsername] = React.useState("");
  const [editAppPassword, setEditAppPassword] = React.useState("");

  const [busyIds, setBusyIds] = React.useState<Set<string>>(() => new Set());
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  // 8-table Website CMS Manager (Read + Create + Update with Approval Gate)
  const [cmsManagerItem, setCmsManagerItem] =
    React.useState<PlatformIntegrationRow | null>(null);
  const [cmsSiteName, setCmsSiteName] = React.useState("");
  const [cmsCollections, setCmsCollections] = React.useState<
    Record<string, Array<Record<string, unknown>>>
  >({});
  const [activeCmsTab, setActiveCmsTab] = React.useState("blog_posts");
  const [cmsLoading, setCmsLoading] = React.useState(false);
  const [cmsSaving, setCmsSaving] = React.useState(false);
  const [cmsEditorMode, setCmsEditorMode] = React.useState<
    "create" | "update" | null
  >(null);
  const [cmsTargetId, setCmsTargetId] = React.useState<
    string | number | undefined
  >(undefined);
  const [cmsJsonDraft, setCmsJsonDraft] = React.useState("");
  const [cmsAiInstruction, setCmsAiInstruction] = React.useState("");
  const [cmsAiWorking, setCmsAiWorking] = React.useState(false);
  const [cmsAiSummary, setCmsAiSummary] = React.useState<string | null>(null);
  const [cmsCreatedStudioId, setCmsCreatedStudioId] = React.useState<
    string | null
  >(null);

  React.useEffect(() => {
    setItems(initialIntegrations);
  }, [initialIntegrations]);

  function setBusy(id: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function handlePlatformChange(
    next: "facebook" | "tiktok" | "website_cms" | "ga4" | "gsc",
  ) {
    setPlatform(next);
    if (next !== "website_cms") {
      setEndpointUrl("");
      setUsername("");
      setAppPassword("");
    }
  }

  function openRotatePanel(item: PlatformIntegrationRow) {
    if (editingId === item.id) {
      setEditingId(null);
      return;
    }
    setEditingId(item.id);
    setEditMode(item.mode === "live" ? "live" : "mock_sandbox");
    setEditEndpointUrl(item.endpointUrl ?? "");
    setEditAccessToken("");
    setEditUsername("");
    setEditAppPassword("");
  }

  async function handleAnalyzePlan(
    item: PlatformIntegrationRow,
    overridePublicUrl?: string,
  ) {
    setAnalyzingId(item.id);
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}/analyze-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            publicUrl: overridePublicUrl?.trim() || undefined,
            generateIdeas: true,
            createExperiments: true,
            saveToKnowledgeBase: true,
          }),
        },
      );
      const json = (await res.json()) as {
        success?: boolean;
        data?: {
          integration: PlatformIntegrationRow | null;
          plan: ChannelGrowthPlanSnapshot;
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(
          json.error?.message ??
            "Không thể chạy AI phân tích kênh & lập kế hoạch phát triển.",
        );
        return;
      }
      if (json.data.integration) {
        setItems((prev) =>
          prev.map((row) =>
            row.id === item.id ? json.data!.integration! : row,
          ),
        );
      }
      setSuccess(
        `AI đã phân tích "${item.displayName}" và lập kế hoạch phát triển (tạo ${json.data.plan.ideasCreated} ý tưởng mới & ${json.data.plan.experimentsCreated} thử nghiệm tăng trưởng)!`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi chạy AI phân tích kênh.");
    } finally {
      setAnalyzingId(null);
      setBusy(item.id, false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccess(null);
    try {
      const credentials =
        mode === "live"
          ? {
              ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
              ...((platform === "gsc" || platform === "ga4") &&
              refreshToken.trim()
                ? { refreshToken: refreshToken.trim() }
                : {}),
              ...((platform === "gsc" || platform === "ga4") && clientId.trim()
                ? { clientId: clientId.trim() }
                : {}),
              ...((platform === "gsc" || platform === "ga4") &&
              clientSecret.trim()
                ? { clientSecret: clientSecret.trim() }
                : {}),
              ...(platform === "website_cms" && username.trim()
                ? { username: username.trim() }
                : {}),
              ...(platform === "website_cms" && appPassword.trim()
                ? { appPassword: appPassword.trim() }
                : {}),
            }
          : undefined;

      const trimmedPublicUrl = publicUrl.trim();
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/integrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          mode,
          displayName,
          accountIdentifier,
          publicUrl: trimmedPublicUrl || null,
          endpointUrl:
            platform === "website_cms" ? endpointUrl.trim() || null : null,
          credentials,
        }),
      });
      const json = (await res.json()) as {
        data?: { integration: PlatformIntegrationRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể kết nối tài khoản nền tảng.");
        return;
      }
      const createdIntegration = json.data.integration;
      setItems((prev) => [createdIntegration, ...prev]);
      setDisplayName("");
      setAccountIdentifier("");
      setPublicUrl("");
      setEndpointUrl("");
      setAccessToken("");
      setUsername("");
      setAppPassword("");

      if (autoAnalyzeOnCreate && canAnalyzeAi) {
        setSuccess(
          `Đã kết nối "${createdIntegration.displayName}". Đội ngũ AI đang tự động phân tích kênh và lập kế hoạch phát triển...`,
        );
        await handleAnalyzePlan(createdIntegration, trimmedPublicUrl);
      } else {
        setSuccess(
          mode === "mock_sandbox"
            ? `Đã thêm kênh "${createdIntegration.displayName}" ở chế độ MOCK_SANDBOX (an toàn, không đăng thật).`
            : `Đã kết nối kênh LIVE "${createdIntegration.displayName}" (token mã hóa AES-256-GCM). Hãy bấm "Kiểm tra sức khỏe" để xác minh.`,
        );
        router.refresh();
      }
    } catch {
      setError("Lỗi kết nối khi lưu tích hợp.");
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveRotate(item: PlatformIntegrationRow) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const credentials =
        editAccessToken.trim() || editUsername.trim() || editAppPassword.trim()
          ? {
              ...(editAccessToken.trim()
                ? { accessToken: editAccessToken.trim() }
                : {}),
              ...(item.platform === "website_cms" && editUsername.trim()
                ? { username: editUsername.trim() }
                : {}),
              ...(item.platform === "website_cms" && editAppPassword.trim()
                ? { appPassword: editAppPassword.trim() }
                : {}),
            }
          : undefined;

      const payload: Record<string, unknown> = {
        mode: editMode,
        ...(credentials ? { credentials } : {}),
        ...(item.platform === "website_cms"
          ? { endpointUrl: editEndpointUrl.trim() || null }
          : {}),
      };

      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const json = (await res.json()) as {
        data?: { integration: PlatformIntegrationRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể cập nhật cấu hình kết nối.");
        return;
      }
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? json.data!.integration : x)),
      );
      setEditingId(null);
      setEditAccessToken("");
      setEditUsername("");
      setEditAppPassword("");
      setSuccess(
        `Đã cập nhật thông tin kết nối cho "${json.data.integration.displayName}".`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi cập nhật thông tin xác thực.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleHealthCheck(item: PlatformIntegrationRow) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}/health`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        data?: {
          integration: PlatformIntegrationRow;
          health: { message: string; healthStatus: string };
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể kiểm tra sức khỏe kết nối.");
        return;
      }
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? json.data!.integration : x)),
      );
      if (
        json.data.health.healthStatus === "healthy" ||
        json.data.health.healthStatus === "mock_sandbox"
      ) {
        setSuccess(`Kiểm tra "${item.displayName}": ${json.data.health.message}`);
      } else {
        setError(`Kiểm tra "${item.displayName}": ${json.data.health.message}`);
      }
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi kiểm tra sức khỏe.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleSyncWebsiteCms(item: PlatformIntegrationRow) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}/sync-cms`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        data?: {
          siteName: string;
          collectionsSynced: string[];
          totalRowsSynced: number;
          upsertedDocs: number;
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(
          json.error?.message ?? "Không thể đồng bộ dữ liệu từ Website CMS.",
        );
        return;
      }
      setSuccess(
        `Đã đồng bộ ${json.data.collectionsSynced.length} bảng (${json.data.totalRowsSynced} bản ghi: ${json.data.collectionsSynced.join(", ")}) từ "${json.data.siteName}" vào Kho Tri thức!`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi đồng bộ Website CMS.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleOpenCmsManager(item: PlatformIntegrationRow) {
    setCmsManagerItem(item);
    setCmsLoading(true);
    setCmsEditorMode(null);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}/cms-collections`,
      );
      const json = (await res.json()) as {
        data?: {
          siteName: string;
          collections: Record<string, Array<Record<string, unknown>>>;
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(
          json.error?.message ?? "Không thể tải dữ liệu 8 bảng từ Website CMS.",
        );
        return;
      }
      setCmsSiteName(json.data.siteName);
      setCmsCollections(json.data.collections);
    } catch {
      setError("Lỗi kết nối khi đọc dữ liệu Website CMS.");
    } finally {
      setCmsLoading(false);
    }
  }

  async function handleAskAiReviseCmsRecord() {
    if (!cmsManagerItem || !cmsAiInstruction.trim() || cmsAiWorking) return;
    setCmsAiWorking(true);
    setCmsAiSummary(null);
    setCmsCreatedStudioId(null);
    setError(null);
    try {
      let currentRecord: Record<string, unknown> = {};
      try {
        currentRecord = JSON.parse(cmsJsonDraft) as Record<string, unknown>;
      } catch {
        setError("Dữ liệu bản ghi hiện tại không phải JSON hợp lệ.");
        return;
      }
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${cmsManagerItem.id}/cms-collections/ai-revise`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            collection: activeCmsTab,
            ...(cmsTargetId !== undefined ? { targetId: cmsTargetId } : {}),
            currentRecord,
            instruction: cmsAiInstruction.trim(),
          }),
        },
      );
      const json = (await res.json()) as {
        data?: {
          proposedData: Record<string, unknown>;
          summary: string;
          agentName: string;
          contentItemId?: string | null;
          qaScore?: number;
          qaVerdict?: string;
          pipelineSteps?: string[];
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "AI chưa thể chỉnh sửa bản ghi này.");
        return;
      }
      setCmsJsonDraft(JSON.stringify(json.data.proposedData, null, 2));
      setCmsCreatedStudioId(json.data.contentItemId ?? null);
      const qaBadge =
        typeof json.data.qaScore === "number"
          ? ` | 🛡️ QA Gate: ${json.data.qaScore}/100đ (${json.data.qaVerdict ?? "PASS"})`
          : "";
      const stepsText =
        Array.isArray(json.data.pipelineSteps) &&
        json.data.pipelineSteps.length > 0
          ? ` [${json.data.pipelineSteps.join(" → ")}]`
          : "";
      setCmsAiSummary(
        `🤖 ${json.data.agentName}${qaBadge}: ${json.data.summary}${stepsText}`,
      );
    } catch {
      setError("Lỗi kết nối khi gọi AI chỉnh sửa bản ghi Website.");
    } finally {
      setCmsAiWorking(false);
    }
  }

  async function handleSubmitCmsMutation() {
    if (!cmsManagerItem || !cmsEditorMode || cmsSaving) return;
    setCmsSaving(true);
    setError(null);
    setSuccess(null);
    try {
      let parsedData: Record<string, unknown>;
      try {
        parsedData = JSON.parse(cmsJsonDraft) as Record<string, unknown>;
      } catch {
        setError("Dữ liệu JSON chỉnh sửa chưa đúng định dạng.");
        return;
      }
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${cmsManagerItem.id}/cms-collections`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: cmsEditorMode,
            collection: activeCmsTab,
            ...(cmsEditorMode === "update" && cmsTargetId !== undefined
              ? { id: cmsTargetId }
              : {}),
            data: parsedData,
          }),
        },
      );
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Không thể ghi thay đổi sang Website DB.");
        return;
      }
      setSuccess(
        cmsEditorMode === "create"
          ? `Đã thêm mới bản ghi vào bảng '${activeCmsTab}' trên Website!`
          : `Đã cập nhật bản ghi #${String(cmsTargetId)} trong bảng '${activeCmsTab}' trên Website!`,
      );
      setCmsEditorMode(null);
      await handleOpenCmsManager(cmsManagerItem);
    } catch {
      setError("Lỗi kết nối khi ghi dữ liệu sang Website CMS.");
    } finally {
      setCmsSaving(false);
    }
  }

  async function handleUpdateAutoReply(
    item: PlatformIntegrationRow,
    patch: {
      autoReplyEnabled?: boolean;
      autoReplyAgentSlug?: "sales-assistant" | "customer-care";
      webhookVerifyToken?: string;
    },
  ) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setError(
          json.error?.message ?? "Không thể cập nhật cài đặt AI Tự động Rep.",
        );
        return;
      }
      setSuccess(
        patch.autoReplyEnabled !== undefined
          ? patch.autoReplyEnabled
            ? `🤖 Đã BẬT AI Tự động Rep Messenger cho "${item.displayName}".`
            : `Đã TẮT AI Tự động Rep (chuyển về chế độ soạn nháp chờ duyệt) cho "${item.displayName}".`
          : `Đã cập nhật cấu hình AI Auto-Reply cho "${item.displayName}".`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi lưu cài đặt AI Auto-Reply.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleToggleStatus(item: PlatformIntegrationRow) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    const nextStatus = item.status === "active" ? "paused" : "active";
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      const json = (await res.json()) as {
        data?: { integration: PlatformIntegrationRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể đổi trạng thái kết nối.");
        return;
      }
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? json.data!.integration : x)),
      );
      setSuccess(
        nextStatus === "active"
          ? `Đã kích hoạt lại kết nối "${item.displayName}".`
          : `Đã tạm dừng kết nối "${item.displayName}".`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi cập nhật trạng thái.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleDelete(item: PlatformIntegrationRow) {
    if (
      !window.confirm(
        `Xác nhận gỡ kết nối "${item.displayName}" (${item.platform}) khỏi workspace?`,
      )
    ) {
      return;
    }
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Không thể gỡ kết nối nền tảng.");
        return;
      }
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setSuccess(`Đã gỡ kết nối "${item.displayName}".`);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi gỡ tài khoản.");
    } finally {
      setBusy(item.id, false);
    }
  }

  const healthyCount = items.filter((i) => i.healthStatus === "healthy").length;
  const sandboxCount = items.filter((i) => i.mode === "mock_sandbox").length;
  const issueCount = items.filter(
    (i) =>
      i.healthStatus === "degraded" ||
      i.healthStatus === "expired" ||
      i.healthStatus === "disconnected" ||
      i.status === "disconnected",
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Share2 className="h-6 w-6 text-primary" />
            Tài khoản MXH &amp; Tích hợp Nền tảng
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý kết nối Facebook, TikTok, Website CMS, GA4 &amp; GSC. Hỗ trợ
            minh bạch 2 chế độ: <strong>MOCK_SANDBOX</strong> (kiểm thử an toàn)
            và <strong>LIVE</strong> (mã hóa AES-256-GCM).
          </p>
        </div>
        <Badge variant="outline">{items.length} kết nối</Badge>
      </div>

      {/* Health Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Kết nối LIVE khỏe mạnh</CardDescription>
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{healthyCount}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              OAuth / API Token mã hóa AES-256-GCM đã xác minh
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Kết nối MOCK_SANDBOX</CardDescription>
            <Activity className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{sandboxCount}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              An toàn để kiểm thử luồng xuất bản không đăng thật
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Cảnh báo / Chưa xác minh / Ngắt kết nối</CardDescription>
            <AlertCircle className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{issueCount}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Cần kiểm tra sức khỏe hoặc xoay vòng OAuth token
            </p>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Thêm kết nối nền tảng mới</CardTitle>
            <CardDescription>
              Chọn <strong>MOCK_SANDBOX</strong> nếu chưa gắn OAuth token thật,
              hoặc chọn <strong>LIVE</strong> và nhập token HTTPS chính thức.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="int-platform">Nền tảng</Label>
                  <select
                    id="int-platform"
                    suppressHydrationWarning
                    value={platform}
                    onChange={(e) =>
                      handlePlatformChange(
                        e.target.value as
                          | "facebook"
                          | "tiktok"
                          | "website_cms"
                          | "ga4"
                          | "gsc",
                      )
                    }
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {Object.entries(PLATFORM_META).map(([key, meta]) => (
                      <option key={key} value={key}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="int-mode">Chế độ vận hành</Label>
                  <select
                    id="int-mode"
                    suppressHydrationWarning
                    value={mode}
                    onChange={(e) =>
                      setMode(e.target.value as "mock_sandbox" | "live")
                    }
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="mock_sandbox">MOCK_SANDBOX (Kiểm thử $0)</option>
                    <option value="live">LIVE (Kết nối OAuth/API thật)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="int-name">Tên hiển thị *</Label>
                  <Input
                    id="int-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="VD: Fanpage Chính Thức"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="int-acc-id">ID Tài khoản / Page / Site *</Label>
                  <Input
                    id="int-acc-id"
                    value={accountIdentifier}
                    onChange={(e) => setAccountIdentifier(e.target.value)}
                    placeholder={PLATFORM_META[platform]?.idPlaceholder ?? "ID"}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="int-public-url" className="flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-primary" />
                    Link công khai của Website / Page / TikTok (để AI quét &amp; lập kế hoạch)
                  </Label>
                  <Input
                    id="int-public-url"
                    type="url"
                    value={publicUrl}
                    onChange={(e) => setPublicUrl(e.target.value)}
                    placeholder={
                      platform === "website_cms"
                        ? "https://www.daykemit.edu.vn/"
                        : platform === "tiktok"
                          ? "https://www.tiktok.com/@tenkenh"
                          : "https://www.facebook.com/tenpage"
                    }
                  />
                </div>
                {canAnalyzeAi && (
                  <div className="flex items-end pb-1.5">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={autoAnalyzeOnCreate}
                        onChange={(e) => setAutoAnalyzeOnCreate(e.target.checked)}
                        className="h-4 w-4 rounded border-input"
                      />
                      Tự động để AI phân tích kênh &amp; lập kế hoạch phát triển ngay sau khi lưu
                    </label>
                  </div>
                )}
              </div>

              {platform === "website_cms" && (
                <div className="space-y-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="int-endpoint">
                      HTTPS REST Endpoint {mode === "live" ? "*" : "(tùy chọn ở Sandbox)"}
                    </Label>
                    <Input
                      id="int-endpoint"
                      type="url"
                      value={endpointUrl}
                      onChange={(e) => setEndpointUrl(e.target.value)}
                      placeholder="https://example.com/wp-json/wp/v2/posts hoặc /api/cms/posts"
                      required={mode === "live"}
                    />
                  </div>
                  <details className="rounded-lg border border-border/80 bg-muted/30 p-3 text-xs">
                    <summary className="cursor-pointer font-medium text-foreground">
                      📘 Web tự code (Next.js / Node / Laravel)? Xem chuẩn API{" "}
                      <code>/api/cms/posts</code> (gắn trong 5 phút)
                    </summary>
                    <div className="mt-2 space-y-2 text-muted-foreground">
                      <p>
                        Hệ thống gửi <code>GET</code> (check kết nối) và{" "}
                        <code>POST</code> với header{" "}
                        <code>Authorization: Bearer &lt;CMS_API_TOKEN&gt;</code>{" "}
                        cùng JSON{" "}
                        <code>{`{ title, content, slug, status, meta }`}</code>,
                        nhận lại <code>{`{ id, url }`}</code>.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const tpl = [
                            `import crypto from "crypto";`,
                            `import { NextResponse } from "next/server";`,
                            ``,
                            `function isAuthorized(req: Request) {`,
                            `  const expected = process.env.CMS_API_TOKEN?.trim();`,
                            `  if (!expected) return false;`,
                            `  const auth = req.headers.get("authorization") ?? "";`,
                            `  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";`,
                            `  return token.length === expected.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));`,
                            `}`,
                            ``,
                            `export async function GET(req: Request) {`,
                            `  if (!isAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });`,
                            `  return NextResponse.json({ ok: true, status: "healthy" });`,
                            `}`,
                            ``,
                            `export async function POST(req: Request) {`,
                            `  if (!isAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });`,
                            `  const body = await req.json();`,
                            `  // Lưu body (title, content, slug, meta) vào DB website của bạn`,
                            `  const id = crypto.randomUUID();`,
                            `  return NextResponse.json({ id, url: \`\${process.env.NEXT_PUBLIC_SITE_URL}/blog/\${body.slug || id}\` }, { status: 201 });`,
                            `}`,
                          ].join("\n");
                          void navigator.clipboard?.writeText(tpl);
                          setSuccess(
                            "Đã copy code mẫu src/app/api/cms/posts/route.ts cho Next.js!",
                          );
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                      >
                        📋 Copy file mẫu Next.js (/api/cms/posts)
                      </button>
                    </div>
                  </details>
                </div>
              )}

              {mode === "live" && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20 p-4 space-y-3">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                    Thông tin xác thực LIVE sẽ được mã hóa AES-256-GCM trước khi
                    lưu và KHÔNG BAO GIỜ hiển thị lại dạng văn bản thuần.
                  </p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="int-token">
                        {platform === "gsc" || platform === "ga4"
                          ? "Service Account JSON (vĩnh viễn) hoặc Access Token"
                          : "OAuth Access / Bearer Token"}
                      </Label>
                      <Input
                        id="int-token"
                        type="password"
                        value={accessToken}
                        onChange={(e) => setAccessToken(e.target.value)}
                        placeholder={
                          platform === "gsc" || platform === "ga4"
                            ? '{"type":"service_account",...} hoặc ya29...'
                            : "EAAB... / Bearer token"
                        }
                      />
                    </div>
                    {(platform === "gsc" || platform === "ga4") && (
                      <>
                        <div className="space-y-1">
                          <Label htmlFor="int-refresh-token">
                            OAuth Refresh Token (nếu không dùng JSON)
                          </Label>
                          <Input
                            id="int-refresh-token"
                            type="password"
                            value={refreshToken}
                            onChange={(e) => setRefreshToken(e.target.value)}
                            placeholder="1//04..."
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="int-client-id">
                            Google Client ID (tùy chọn)
                          </Label>
                          <Input
                            id="int-client-id"
                            value={clientId}
                            onChange={(e) => setClientId(e.target.value)}
                            placeholder="123456-xxx.apps.googleusercontent.com"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="int-client-secret">
                            Google Client Secret (tùy chọn)
                          </Label>
                          <Input
                            id="int-client-secret"
                            type="password"
                            value={clientSecret}
                            onChange={(e) => setClientSecret(e.target.value)}
                            placeholder="GOCSPX-..."
                          />
                        </div>
                      </>
                    )}
                    {platform === "website_cms" && (
                      <>
                        <div className="space-y-1">
                          <Label htmlFor="int-user">WP Username (tùy chọn)</Label>
                          <Input
                            id="int-user"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            placeholder="wp-editor"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="int-app-pass">WP App Password</Label>
                          <Input
                            id="int-app-pass"
                            type="password"
                            value={appPassword}
                            onChange={(e) => setAppPassword(e.target.value)}
                            placeholder="xxxx xxxx xxxx"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              <Button type="submit" disabled={creating}>
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Lưu kết nối nền tảng
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Chưa có tài khoản nền tảng nào được kết nối. Hãy thêm kênh ở trên (có
            thể bắt đầu bằng <strong>MOCK_SANDBOX</strong> để kiểm thử Hàng đợi
            Xuất bản).
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => {
            const isBusy = busyIds.has(item.id);
            const isEditing = editingId === item.id;
            const hb = HEALTH_BADGE[item.healthStatus] ?? {
              label: item.healthStatus,
              variant: "outline" as const,
            };
            return (
              <Card key={item.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-base truncate">
                        {item.displayName}
                      </CardTitle>
                      <CardDescription>
                        {PLATFORM_META[item.platform]?.label ?? item.platform} •{" "}
                        <code>{item.accountIdentifier}</code>
                      </CardDescription>
                    </div>
                    <Badge
                      variant={hb.variant}
                      className="shrink-0 whitespace-nowrap"
                    >
                      {hb.label}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge
                      variant={item.status === "active" ? "success" : "outline"}
                    >
                      {STATUS_LABEL[item.status] ?? item.status}
                    </Badge>
                    <Badge variant="outline">
                      {item.mode === "live" ? "LIVE" : "MOCK_SANDBOX"}
                    </Badge>
                    {item.hasCredentials && item.credentialHint && (
                      <Badge variant="outline">Key: {item.credentialHint}</Badge>
                    )}
                  </div>

                  {item.endpointUrl && (
                    <p className="text-muted-foreground truncate">
                      Endpoint: <code>{item.endpointUrl}</code>
                    </p>
                  )}
                  {item.lastHealthCheckAt && (
                    <p className="text-muted-foreground">
                      Kiểm tra gần nhất:{" "}
                      {formatDateTime(item.lastHealthCheckAt, timezone)}
                    </p>
                  )}
                  {item.lastHealthError && (
                    <p className="rounded bg-red-50 dark:bg-red-950/40 p-2 text-red-700 dark:text-red-300">
                      {item.lastHealthError}
                    </p>
                  )}

                  {isEditing && canManage && (
                    <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
                      <p className="font-medium text-foreground">
                        Cập nhật chế độ / Xoay vòng OAuth Token
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor={`edit-mode-${item.id}`}>Chế độ</Label>
                          <select
                            id={`edit-mode-${item.id}`}
                            value={editMode}
                            onChange={(e) =>
                              setEditMode(
                                e.target.value as "mock_sandbox" | "live",
                              )
                            }
                            className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="mock_sandbox">MOCK_SANDBOX</option>
                            <option value="live">LIVE</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`edit-token-${item.id}`}>
                            Access / Bearer Token mới
                          </Label>
                          <Input
                            id={`edit-token-${item.id}`}
                            type="password"
                            value={editAccessToken}
                            onChange={(e) => setEditAccessToken(e.target.value)}
                            placeholder="Để trống nếu giữ nguyên"
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                      {item.platform === "website_cms" && (
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div className="space-y-1 sm:col-span-3">
                            <Label htmlFor={`edit-ep-${item.id}`}>
                              HTTPS Endpoint
                            </Label>
                            <Input
                              id={`edit-ep-${item.id}`}
                              type="url"
                              value={editEndpointUrl}
                              onChange={(e) => setEditEndpointUrl(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`edit-user-${item.id}`}>
                              WP Username
                            </Label>
                            <Input
                              id={`edit-user-${item.id}`}
                              value={editUsername}
                              onChange={(e) => setEditUsername(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <Label htmlFor={`edit-pass-${item.id}`}>
                              WP App Password
                            </Label>
                            <Input
                              id={`edit-pass-${item.id}`}
                              type="password"
                              value={editAppPassword}
                              onChange={(e) => setEditAppPassword(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleSaveRotate(item)}
                        >
                          Lưu cập nhật
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                        >
                          Hủy
                        </Button>
                      </div>
                    </div>
                  )}

                  {item.platform === "facebook" && canManage && (
                    <div className="space-y-2 rounded-xl border border-blue-500/25 bg-blue-500/5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            🤖 AI Tự động Rep Messenger trên Fanpage
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Khách nhắn tới Page → AI đọc Hồ sơ &amp; Kho tri thức để tự động nhắn trả lời (vẫn tự dừng nếu gặp khiếu nại/hoàn tiền).
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            item.metadata?.autoReplyEnabled === true
                              ? "default"
                              : "outline"
                          }
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateAutoReply(item, {
                              autoReplyEnabled:
                                item.metadata?.autoReplyEnabled !== true,
                              webhookVerifyToken:
                                typeof item.metadata?.webhookVerifyToken ===
                                  "string" &&
                                item.metadata.webhookVerifyToken.trim()
                                  ? undefined
                                  : `amos-${workspaceId.slice(0, 8)}`,
                            })
                          }
                        >
                          {item.metadata?.autoReplyEnabled === true
                            ? "✅ Đang BẬT Tự động Rep"
                            : "⏸️ Đang TẮT (Bấm để BẬT)"}
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-medium text-muted-foreground">
                          AI phụ trách:
                        </span>
                        <select
                          suppressHydrationWarning
                          value={
                            item.metadata?.autoReplyAgentSlug ===
                            "customer-care"
                              ? "customer-care"
                              : "sales-assistant"
                          }
                          disabled={isBusy}
                          onChange={(e) =>
                            void handleUpdateAutoReply(item, {
                              autoReplyAgentSlug:
                                e.target.value === "customer-care"
                                  ? "customer-care"
                                  : "sales-assistant",
                            })
                          }
                          className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="sales-assistant">
                            AI Sales Assistant (Tư vấn &amp; Chốt đơn)
                          </option>
                          <option value="customer-care">
                            AI Customer Care (CSKH &amp; Giải đáp)
                          </option>
                        </select>
                        <span className="text-muted-foreground">
                          • Webhook:{" "}
                          <code className="rounded bg-muted px-1 py-0.5">
                            /api/webhooks/facebook
                          </code>{" "}
                          (Verify Token:{" "}
                          <code className="rounded bg-muted px-1 py-0.5">
                            {typeof item.metadata?.webhookVerifyToken ===
                              "string" && item.metadata.webhookVerifyToken
                              ? item.metadata.webhookVerifyToken
                              : `amos-${workspaceId.slice(0, 8)}`}
                          </code>
                          )
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {canAnalyzeAi && (
                      <Button
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleAnalyzePlan(item)}
                      >
                        {analyzingId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {analyzingId === item.id
                          ? "AI đang phân tích..."
                          : "AI Phân tích & Lập kế hoạch"}
                      </Button>
                    )}
                    {item.platform === "website_cms" &&
                      item.mode === "live" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => handleSyncWebsiteCms(item)}
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
                            />
                            Đồng bộ toàn bộ Web → Tri thức
                          </Button>
                          {canManage && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void handleOpenCmsManager(item)}
                            >
                              <Globe className="h-3.5 w-3.5" />
                              Quản lý &amp; Sửa 8 bảng Web
                            </Button>
                          )}
                        </>
                      )}
                    {canCheckHealth && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleHealthCheck(item)}
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
                        />
                        Kiểm tra sức khỏe
                      </Button>
                    )}
                    {canManage && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => openRotatePanel(item)}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Xoay vòng Token
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleToggleStatus(item)}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {item.status === "active" ? "Tạm dừng" : "Kích hoạt"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Gỡ kết nối ${item.displayName}`}
                          disabled={isBusy}
                          onClick={() => handleDelete(item)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </>
                    )}
                  </div>

                  {/* Persisted AI Channel Growth Plan */}
                  {(() => {
                    const plan = item.metadata?.latestGrowthPlan as
                      | ChannelGrowthPlanSnapshot
                      | undefined;
                    if (!plan || !plan.decisionSummary) return null;
                    return (
                      <div className="mt-2 space-y-2.5 rounded-lg border border-primary/30 bg-primary/[0.03] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            <Sparkles className="h-3.5 w-3.5 text-primary" />
                            Kế hoạch phát triển từ AI
                          </span>
                          <Badge
                            variant={
                              plan.scanStatus === "ok"
                                ? "success"
                                : plan.scanStatus === "blocked"
                                  ? "warning"
                                  : "secondary"
                            }
                          >
                            {plan.scanStatus === "ok"
                              ? "Đã quét kênh"
                              : plan.scanStatus === "blocked"
                                ? "Nền tảng chặn quét ẩn danh"
                                : "Từ Hồ sơ & KB"}
                          </Badge>
                        </div>

                        <p className="text-foreground font-medium">
                          {plan.decisionSummary}
                        </p>
                        {plan.summary && (
                          <p className="text-muted-foreground leading-relaxed">
                            {plan.summary}
                          </p>
                        )}

                        {plan.keyPoints?.length > 0 && (
                          <div>
                            <p className="font-semibold text-foreground">
                              Điểm trọng tâm cần phát triển:
                            </p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                              {plan.keyPoints.slice(0, 5).map((pt, idx) => (
                                <li key={idx}>{pt}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {plan.recommendedActions?.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="font-semibold text-foreground">
                              Lộ trình hành động ưu tiên:
                            </p>
                            <ul className="space-y-1.5">
                              {plan.recommendedActions.slice(0, 4).map((act, idx) => (
                                <li
                                  key={idx}
                                  className="rounded border border-border/70 bg-card p-2"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-foreground">
                                      {act.action}
                                    </span>
                                    <Badge
                                      variant={
                                        act.priority === "high"
                                          ? "destructive"
                                          : act.priority === "medium"
                                            ? "warning"
                                            : "secondary"
                                      }
                                    >
                                      {act.priority}
                                    </Badge>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                                    Kỳ vọng: {act.expectedOutcome}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-2 text-[11px]">
                          <Link
                            href="/idea-center"
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                          >
                            <Lightbulb className="h-3 w-3" />
                            {plan.ideasCreated} ý tưởng mới →
                          </Link>
                          <Link
                            href="/content-studio"
                            className="font-medium text-primary hover:underline"
                          >
                            Viết bài ngay →
                          </Link>
                          <Link
                            href="/analytics"
                            className="font-medium text-primary hover:underline"
                          >
                            {plan.experimentsCreated} thử nghiệm tăng trưởng →
                          </Link>
                        </div>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {cmsManagerItem && (
        <Card className="border-primary/40">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="text-base">
                🗂️ Quản lý Database Website ({cmsSiteName || cmsManagerItem.displayName})
              </CardTitle>
              <CardDescription>
                Đọc, Thêm mới (POST) và Chỉnh sửa (PATCH) trực tiếp các bảng công khai
                của Website (khóa cứng accounts, sessions, payments, leads, orders).
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setCmsManagerItem(null)}
            >
              Đóng
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {success && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{success}</span>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(cmsCollections).map(([col, rows]) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => {
                    setActiveCmsTab(col);
                    setCmsEditorMode(null);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                    activeCmsTab === col
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {col} ({rows.length})
                </button>
              ))}
            </div>

            {cmsLoading ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tải dữ liệu live từ Website CMS...
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Bảng <code>{activeCmsTab}</code> (
                    {(cmsCollections[activeCmsTab] ?? []).length} bản ghi)
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const sample = cmsCollections[activeCmsTab]?.[0];
                      const template: Record<string, unknown> = {};
                      if (sample) {
                        for (const [k, v] of Object.entries(sample)) {
                          if (k === "id" || k === "created_at") continue;
                          template[k] = typeof v === "string" ? "" : v;
                        }
                      } else {
                        template.title = "";
                      }
                      setCmsTargetId(undefined);
                      setCmsEditorMode("create");
                      setCmsJsonDraft(JSON.stringify(template, null, 2));
                    }}
                  >
                    + Thêm bản ghi mới
                  </Button>
                </div>

                {cmsEditorMode && (
                  <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/40 p-3 dark:border-amber-800 dark:bg-amber-950/20">
                    <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                      🛡️ Cổng Phê Duyệt:{" "}
                      {cmsEditorMode === "create"
                        ? `Thêm mới vào '${activeCmsTab}'`
                        : `Cập nhật #${String(cmsTargetId)} trong '${activeCmsTab}'`}{" "}
                      — Chỉ ghi vào Database Website sau khi bạn bấm xác nhận bên dưới.
                    </p>

                    <div className="space-y-2 rounded-md border border-indigo-300/70 bg-indigo-50/60 p-2.5 dark:border-indigo-800 dark:bg-indigo-950/30">
                      <p className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                        🤖 Bàn giao AI Website Manager tự sửa (không cần sửa tay JSON):
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          value={cmsAiInstruction}
                          onChange={(e) => setCmsAiInstruction(e.target.value)}
                          disabled={cmsAiWorking}
                          placeholder="VD: Viết lại chuẩn SEO 1500 từ, thêm bảng so sánh, FAQ và CTA thu lead..."
                          className="h-8 flex-1 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={cmsAiWorking || cmsAiInstruction.trim().length < 5}
                          onClick={() => void handleAskAiReviseCmsRecord()}
                          className="shrink-0"
                        >
                          {cmsAiWorking ? (
                            <>
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              AI đang sửa...
                            </>
                          ) : (
                            "✨ Giao AI sửa ngay"
                          )}
                        </Button>
                      </div>
                      {cmsAiSummary && (
                        <div className="space-y-2 rounded bg-background/80 px-2.5 py-2 text-[11px]">
                          <p className="text-emerald-700 dark:text-emerald-300">
                            {cmsAiSummary}
                          </p>
                          {cmsCreatedStudioId ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                onClick={() =>
                                  router.push(
                                    `/content-studio?selected=${cmsCreatedStudioId}`,
                                  )
                                }
                              >
                                🎨 Mở Content Studio để xem trước & duyệt
                              </Button>
                              <span className="text-muted-foreground">
                                (Hoặc bấm nút xác nhận bên dưới để ghi ngay)
                              </span>
                            </div>
                          ) : (
                            <p className="font-semibold text-amber-700 dark:text-amber-300">
                              ⚠️ Bản sửa mới chưa được ghi lên Website — Hãy bấm nút{" "}
                              <span className="underline">
                                ✅ Xác nhận & Ghi vào Website DB
                              </span>{" "}
                              bên dưới để xuất bản thật!
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <textarea
                      rows={10}
                      value={cmsJsonDraft}
                      onChange={(e) => setCmsJsonDraft(e.target.value)}
                      className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                    />
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={cmsSaving || cmsAiWorking}
                        onClick={() => void handleSubmitCmsMutation()}
                      >
                        {cmsSaving
                          ? "Đang ghi vào DB Web..."
                          : "✅ Xác nhận & Ghi vào Website DB"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCmsEditorMode(null);
                          setCmsAiSummary(null);
                        }}
                      >
                        Hủy
                      </Button>
                    </div>
                  </div>
                )}

                <div className="max-h-80 space-y-2 overflow-y-auto">
                  {(cmsCollections[activeCmsTab] ?? []).map((row, idx) => {
                    const rowId = row.id as string | number | undefined;
                    const label =
                      (typeof row.title === "string" && row.title) ||
                      (typeof row.name === "string" && row.name) ||
                      (typeof row.full_name === "string" && row.full_name) ||
                      `Bản ghi #${String(rowId ?? idx + 1)}`;
                    return (
                      <div
                        key={String(rowId ?? idx)}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{label}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            ID: {String(rowId ?? "—")}
                            {typeof row.slug === "string" ? ` · /${row.slug}` : ""}
                            {typeof row.status === "string" ? ` · ${row.status}` : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              const editable: Record<string, unknown> = {};
                              for (const [k, v] of Object.entries(row)) {
                                if (k === "id" || k === "created_at") continue;
                                editable[k] = v;
                              }
                              setCmsTargetId(rowId);
                              setCmsEditorMode("update");
                              setCmsAiSummary(null);
                              setCmsAiInstruction(
                                activeCmsTab === "blog_posts"
                                  ? "Tối ưu lại bài viết chuẩn SEO 1500 từ, bỏ H1 trùng lặp, thêm bảng so sánh, mục FAQ và CTA thu lead hấp dẫn."
                                  : "Tối ưu nội dung hấp dẫn, rõ ràng, tăng tỷ lệ chuyển đổi và đồng bộ đúng thông tin Hồ sơ doanh nghiệp.",
                              );
                              setCmsJsonDraft(JSON.stringify(editable, null, 2));
                            }}
                          >
                            🤖 Giao AI sửa
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const editable: Record<string, unknown> = {};
                              for (const [k, v] of Object.entries(row)) {
                                if (k === "id" || k === "created_at") continue;
                                editable[k] = v;
                              }
                              setCmsTargetId(rowId);
                              setCmsEditorMode("update");
                              setCmsAiSummary(null);
                              setCmsJsonDraft(JSON.stringify(editable, null, 2));
                            }}
                          >
                            ✏️ Sửa tay
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
