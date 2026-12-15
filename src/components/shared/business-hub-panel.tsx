"use client";

import * as React from "react";
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { UserBusinessOverview } from "@/modules/workspaces/repository";

const AI_PROVIDER_OPTIONS = [
  {
    value: "gemini",
    label: "Google Gemini",
    defaultModel: "gemini-2.5-flash",
    placeholder: "AIzaSy...",
  },
  {
    value: "openai",
    label: "OpenAI (GPT)",
    defaultModel: "gpt-4o-mini",
    placeholder: "sk-proj-...",
  },
  {
    value: "anthropic",
    label: "Anthropic (Claude)",
    defaultModel: "claude-3-5-sonnet-latest",
    placeholder: "sk-ant-...",
  },
] as const;

type ProviderKey = (typeof AI_PROVIDER_OPTIONS)[number]["value"];

const MODEL_SUGGESTIONS: Record<ProviderKey, Array<{ id: string; note: string }>> = {
  gemini: [
    { id: "gemini-3.5-flash-lite", note: "15 RPM / 500 RPD (Khuyên dùng)" },
    { id: "gemini-3.1-flash-lite", note: "15 RPM / 500 RPD" },
    { id: "gemini-flash-latest", note: "Alias Flash mới nhất" },
    { id: "gemini-flash-lite-latest", note: "Alias Flash Lite mới nhất" },
    { id: "gemini-3-flash-preview", note: "5 RPM / 20 RPD" },
    { id: "gemini-2.5-flash", note: "2.5 Flash ổn định" },
  ],
  openai: [
    { id: "gpt-4o-mini", note: "Nhanh, tiết kiệm" },
    { id: "gpt-4o", note: "Chất lượng cao" },
  ],
  anthropic: [
    { id: "claude-3-5-sonnet-latest", note: "Viết lách & chiến lược" },
    { id: "claude-3-5-haiku-latest", note: "Nhanh, tiết kiệm" },
  ],
};

interface BusinessHubPanelProps {
  activeWorkspaceId: string;
  initialBusinesses: UserBusinessOverview[];
}

export function BusinessHubPanel({
  activeWorkspaceId,
  initialBusinesses,
}: BusinessHubPanelProps) {
  const [businesses, setBusinesses] =
    React.useState<UserBusinessOverview[]>(initialBusinesses);
  const [loading, setLoading] = React.useState(false);
  const [message, setMessage] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Create new Business form state
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newIndustry, setNewIndustry] = React.useState("");
  const [newWebsiteUrl, setNewWebsiteUrl] = React.useState("");
  const [newAiProvider, setNewAiProvider] = React.useState<ProviderKey>("gemini");
  const [newAiKey, setNewAiKey] = React.useState("");
  const [newAiModel, setNewAiModel] = React.useState("gemini-2.5-flash");

  // Inline API Key editor per Business card
  const [editingKeyBizId, setEditingKeyBizId] = React.useState<string | null>(
    null,
  );
  const [keyProvider, setKeyProvider] = React.useState<ProviderKey>("gemini");
  const [keySecret, setKeySecret] = React.useState("");
  const [keyLabel, setKeyLabel] = React.useState("");
  const [keyModel, setKeyModel] = React.useState("gemini-2.5-flash");
  const [savingKey, setSavingKey] = React.useState(false);
  const [deletingKeyId, setDeletingKeyId] = React.useState<string | null>(null);
  const [discoveringKeyBizId, setDiscoveringKeyBizId] = React.useState<
    string | null
  >(null);
  const [applyingAssignBizId, setApplyingAssignBizId] = React.useState<
    string | null
  >(null);
  const [discoveredByBizId, setDiscoveredByBizId] = React.useState<
    Record<
      string,
      {
        provider: ProviderKey;
        models: Array<{
          id: string;
          displayName: string;
          tier: "lite" | "flash" | "pro";
          suitability: string;
        }>;
        assignments: Array<{
          agentId: string;
          slug: string;
          name: string;
          department: string;
          recommendedModel: string;
          reason: string;
        }>;
      }
    >
  >({});
  const [switchingBizId, setSwitchingBizId] = React.useState<string | null>(null);

  async function handleDeleteBusinessApiKey(
    businessId: string,
    providerId: string,
  ) {
    if (!providerId || deletingKeyId) return;
    setDeletingKeyId(providerId);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${businessId}/ai-providers/${providerId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setMessage({
          type: "error",
          text: json?.error?.message ?? "Không thể xóa API Key.",
        });
        return;
      }
      setMessage({
        type: "success",
        text: "Đã xóa API Key khỏi doanh nghiệp.",
      });
      await refreshBusinesses();
    } finally {
      setDeletingKeyId(null);
    }
  }

  async function handleDiscoverModels(
    bizId: string,
    provider: ProviderKey,
    rawKey?: string,
  ) {
    setDiscoveringKeyBizId(bizId);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${bizId}/ai-providers/discover-models`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider,
            apiKey: rawKey?.trim() || undefined,
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: {
          provider: ProviderKey;
          models: Array<{
            id: string;
            displayName: string;
            tier: "lite" | "flash" | "pro";
            suitability: string;
          }>;
          assignments: Array<{
            agentId: string;
            slug: string;
            name: string;
            department: string;
            recommendedModel: string;
            reason: string;
          }>;
        };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        setMessage({
          type: "error",
          text:
            json?.error?.message ??
            "Không đọc được danh sách model từ API Key.",
        });
        return;
      }
      setDiscoveredByBizId((prev) => ({
        ...prev,
        [bizId]: json.data!,
      }));
      setMessage({
        type: "success",
        text: `Đã đọc được ${json.data.models.length} model khả dụng từ key ${provider.toUpperCase()} và gợi ý model riêng cho ${json.data.assignments.length} AI.`,
      });
    } catch {
      setMessage({
        type: "error",
        text: "Lỗi kết nối khi kiểm tra danh sách model.",
      });
    } finally {
      setDiscoveringKeyBizId(null);
    }
  }

  async function handleApplyDiscoveredAssignments(bizId: string) {
    const disc = discoveredByBizId[bizId];
    if (!disc || disc.assignments.length === 0) return;
    setApplyingAssignBizId(bizId);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${bizId}/agents/bulk-provider`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            modelProvider: disc.provider,
            assignments: disc.assignments.map((a) => ({
              slug: a.slug,
              modelName: a.recommendedModel,
            })),
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: { updatedCount?: number };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setMessage({
          type: "error",
          text:
            json?.error?.message ??
            "Không thể áp dụng phân bổ model cho 18 AI.",
        });
        return;
      }
      setMessage({
        type: "success",
        text: `✅ Đã gán model tối ưu riêng cho ${json?.data?.updatedCount ?? disc.assignments.length} AI Agents!`,
      });
      await refreshBusinesses();
    } finally {
      setApplyingAssignBizId(null);
    }
  }

  const refreshBusinesses = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/workspaces?detailed=1", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        data?: { businesses?: UserBusinessOverview[] };
      };
      if (res.ok && Array.isArray(json.data?.businesses)) {
        setBusinesses(json.data.businesses);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleCreateBusiness(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    setMessage(null);
    try {
      const payload: Record<string, unknown> = {
        name: newName.trim(),
        industry: newIndustry.trim() || undefined,
        websiteUrl: newWebsiteUrl.trim() || undefined,
      };
      if (newAiKey.trim().length >= 8) {
        payload.aiProvider = {
          provider: newAiProvider,
          apiKey: newAiKey.trim(),
          defaultModel: newAiModel.trim() || undefined,
        };
      }

      const res = await fetch("/api/v1/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        data?: { workspace?: { id: string; name: string } };
        error?: { message?: string };
      };
      if (!res.ok) {
        setMessage({
          type: "error",
          text: json.error?.message ?? "Không thể tạo doanh nghiệp mới.",
        });
        return;
      }

      setNewName("");
      setNewIndustry("");
      setNewWebsiteUrl("");
      setNewAiKey("");
      setShowCreateForm(false);
      setMessage({
        type: "success",
        text: `Đã tạo doanh nghiệp "${json.data?.workspace?.name ?? ""}" kèm 18 AI Agent riêng biệt!`,
      });
      await refreshBusinesses();
    } catch {
      setMessage({
        type: "error",
        text: "Lỗi kết nối khi tạo doanh nghiệp mới.",
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveBusinessApiKey(
    e: React.FormEvent,
    businessId: string,
    businessName: string,
  ) {
    e.preventDefault();
    if (keySecret.trim().length < 8 || savingKey) return;
    setSavingKey(true);
    setMessage(null);
    try {
      const providerMeta = AI_PROVIDER_OPTIONS.find(
        (p) => p.value === keyProvider,
      );
      const res = await fetch(`/api/v1/workspaces/${businessId}/ai-providers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: keyProvider,
          displayName:
            keyLabel.trim() || `${providerMeta?.label ?? keyProvider} (Riêng DN)`,
          apiKey: keySecret.trim(),
          defaultModel:
            keyModel.trim() || providerMeta?.defaultModel || "gemini-2.5-flash",
          status: "active",
        }),
      });
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setMessage({
          type: "error",
          text: json.error?.message ?? "Không thể lưu API Key riêng.",
        });
        return;
      }
      const savedKey = keySecret.trim();
      setKeySecret("");
      setKeyLabel("");
      setMessage({
        type: "success",
        text: `Đã mã hóa AES-256-GCM và lưu API Key ${providerMeta?.label ?? keyProvider} riêng cho "${businessName}". Đang đọc model hỗ trợ...`,
      });
      await refreshBusinesses();
      // Auto-discover supported models from the saved key & apply per-AI optimal split
      try {
        const discRes = await fetch(
          `/api/v1/workspaces/${businessId}/ai-providers/discover-models`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ provider: keyProvider, apiKey: savedKey }),
          },
        );
        const discJson = (await discRes.json().catch(() => null)) as {
          data?: {
            provider: ProviderKey;
            models: Array<{
              id: string;
              displayName: string;
              tier: "lite" | "flash" | "pro";
              suitability: string;
            }>;
            assignments: Array<{
              agentId: string;
              slug: string;
              name: string;
              department: string;
              recommendedModel: string;
              reason: string;
            }>;
          };
        } | null;
        if (discRes.ok && discJson?.data) {
          setDiscoveredByBizId((prev) => ({
            ...prev,
            [businessId]: discJson.data!,
          }));
          if (discJson.data.assignments.length > 0) {
            await fetch(
              `/api/v1/workspaces/${businessId}/agents/bulk-provider`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  modelProvider: discJson.data.provider,
                  assignments: discJson.data.assignments.map((a) => ({
                    slug: a.slug,
                    modelName: a.recommendedModel,
                  })),
                }),
              },
            );
          }
          setMessage({
            type: "success",
            text: `✅ Đã lưu Key, đọc ${discJson.data.models.length} model hỗ trợ và tự động phân bổ model riêng cho ${discJson.data.assignments.length} AI!`,
          });
        }
      } catch {
        // Non-fatal: key is already saved
      }
    } catch {
      setMessage({ type: "error", text: "Lỗi kết nối khi lưu API Key." });
    } finally {
      setSavingKey(false);
    }
  }

  async function switchBusinessAndNavigate(
    businessId: string,
    targetPath: string,
    topWindow = false,
  ) {
    setSwitchingBizId(businessId);
    try {
      await fetch("/api/v1/workspaces/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: businessId }),
      });
      if (topWindow && typeof window !== "undefined" && window.top) {
        window.top.location.href = targetPath;
      } else {
        window.location.href = targetPath;
      }
    } finally {
      setSwitchingBizId(null);
    }
  }

  const isEmbedded =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("embed") === "1";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Building2 className="h-6 w-6 text-indigo-500" />
            Trung tâm Quản lý Đa Doanh nghiệp
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Mỗi Doanh nghiệp tách biệt 100%: Hồ sơ, 18 AI Agent, Bộ nhớ học Web,{" "}
            <strong>AI API Key riêng</strong> và kết nối{" "}
            <strong>Facebook Page / Website / TikTok</strong> độc lập.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshBusinesses()}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setShowCreateForm((v) => !v)}
          >
            <Plus className="h-4 w-4" />
            Thêm Doanh nghiệp mới
          </Button>
        </div>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            message.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          {message.text}
        </div>
      )}

      {showCreateForm && (
        <Card className="border-indigo-500/40 bg-indigo-500/5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-indigo-500" />
              Khởi tạo Doanh nghiệp mới (Tự động cấp 18 AI Agent riêng)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleCreateBusiness(e)} className="space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">
                    Tên Doanh nghiệp *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="VD: Nha khoa Ánh Dương, DaykemIT..."
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">
                    Ngành nghề / Lĩnh vực
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={newIndustry}
                    onChange={(e) => setNewIndustry(e.target.value)}
                    placeholder="VD: Đào tạo lập trình IT, Mỹ phẩm..."
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">
                    Website chính (tùy chọn)
                  </label>
                  <input
                    type="url"
                    maxLength={300}
                    value={newWebsiteUrl}
                    onChange={(e) => setNewWebsiteUrl(e.target.value)}
                    placeholder="https://doanhnghiep.vn"
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card/80 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-bold">
                  <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                  AI API Key riêng cho Doanh nghiệp này (Tùy chọn — mã hóa AES-256-GCM)
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Nhập để tách riêng chi phí & hạn mức AI cho doanh nghiệp này. Nếu
                  để trống, hệ thống sẽ tạm dùng Key mặc định và bạn có thể nhập
                  sau bất kỳ lúc nào.
                </p>
                <div className="mt-3 grid gap-2.5 md:grid-cols-3">
                  <select
                    value={newAiProvider}
                    onChange={(e) => {
                      const val = e.target.value as ProviderKey;
                      setNewAiProvider(val);
                      const meta = AI_PROVIDER_OPTIONS.find(
                        (p) => p.value === val,
                      );
                      if (meta) setNewAiModel(meta.defaultModel);
                    }}
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {AI_PROVIDER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="password"
                    value={newAiKey}
                    onChange={(e) => setNewAiKey(e.target.value)}
                    placeholder={
                      AI_PROVIDER_OPTIONS.find((p) => p.value === newAiProvider)
                        ?.placeholder ?? "API Key..."
                    }
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <input
                    type="text"
                    value={newAiModel}
                    onChange={(e) => setNewAiModel(e.target.value)}
                    placeholder="Model mặc định (VD: gemini-2.5-flash)"
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCreateForm(false)}
                >
                  Hủy
                </Button>
                <Button type="submit" size="sm" disabled={creating || !newName.trim()}>
                  {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                  {creating ? "Đang khởi tạo..." : "Tạo Doanh nghiệp & 18 AI"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {businesses.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Chưa có doanh nghiệp nào. Hãy bấm <strong>Thêm Doanh nghiệp mới</strong> ở trên.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {businesses.map((biz) => {
            const isActive = biz.id === activeWorkspaceId;
            const isEditingKey = editingKeyBizId === biz.id;
            const isSwitching = switchingBizId === biz.id;

            return (
              <Card
                key={biz.id}
                className={
                  isActive
                    ? "border-indigo-500/60 shadow-sm ring-1 ring-indigo-500/20"
                    : ""
                }
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="truncate text-lg">
                          🏢 {biz.brandName || biz.name}
                        </CardTitle>
                        {isActive && (
                          <Badge variant="default" className="text-[11px]">
                            Đang mở
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {biz.industry || "Chưa cập nhật ngành nghề"}
                        {biz.websiteUrl ? ` · ${biz.websiteUrl}` : ""}
                      </p>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[11px]">
                      {biz.roleName}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {/* Section 1: Per-Business AI API Key */}
                  <div className="rounded-xl border border-border bg-muted/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                        <span>AI API Key riêng:</span>
                        {biz.aiKeys.hasCustomKey ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            <ShieldCheck className="h-3 w-3" />
                            Key riêng ({biz.aiKeys.activeProviders.length})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            ⚠️ Chưa gắn Key riêng
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => {
                          if (isEditingKey) {
                            setEditingKeyBizId(null);
                          } else {
                            setEditingKeyBizId(biz.id);
                            setKeySecret("");
                          }
                        }}
                      >
                        <KeyRound className="h-3 w-3" />
                        {isEditingKey ? "Đóng" : "Thêm / Quản lý API Key"}
                      </Button>
                    </div>

                    {biz.aiKeys.activeProviders.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {biz.aiKeys.activeProviders.map((p, idx) => (
                          <span
                            key={p.id ?? `${biz.id}-${p.provider}-${idx}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-0.5 text-[11px]"
                          >
                            <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                            <strong>{p.provider.toUpperCase()}</strong>
                            <span className="text-muted-foreground">
                              {p.displayName} · {p.keyHint ?? "••••"} · {p.defaultModel}
                            </span>
                            {p.id && (
                              <button
                                type="button"
                                title="Xóa API Key này"
                                disabled={deletingKeyId === p.id}
                                onClick={() =>
                                  void handleDeleteBusinessApiKey(biz.id, p.id!)
                                }
                                className="ml-0.5 rounded px-1 text-rose-500 hover:bg-rose-500/15 disabled:opacity-40"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {isEditingKey && (
                      <form
                        onSubmit={(e) =>
                          void handleSaveBusinessApiKey(
                            e,
                            biz.id,
                            biz.brandName || biz.name,
                          )
                        }
                        className="mt-3 space-y-2 border-t border-border pt-3"
                      >
                        <div className="grid gap-2 sm:grid-cols-3">
                          <select
                            value={keyProvider}
                            onChange={(e) => {
                              const val = e.target.value as ProviderKey;
                              setKeyProvider(val);
                              const meta = AI_PROVIDER_OPTIONS.find(
                                (p) => p.value === val,
                              );
                              if (meta) setKeyModel(meta.defaultModel);
                            }}
                            className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs"
                          >
                            {AI_PROVIDER_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            list={`model-presets-${biz.id}`}
                            value={keyModel}
                            onChange={(e) => setKeyModel(e.target.value)}
                            placeholder="Model (VD: gpt-4o-mini)"
                            className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs"
                          />
                          <input
                            type="text"
                            value={keyLabel}
                            onChange={(e) => setKeyLabel(e.target.value)}
                            placeholder="Tên gợi nhớ (tùy chọn)"
                            className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs"
                          />
                          <datalist id={`model-presets-${biz.id}`}>
                            {MODEL_SUGGESTIONS[keyProvider].map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.id} — {m.note}
                              </option>
                            ))}
                          </datalist>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="password"
                            required
                            minLength={8}
                            value={keySecret}
                            onChange={(e) => setKeySecret(e.target.value)}
                            placeholder="Dán API Key riêng của doanh nghiệp này..."
                            className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 text-xs"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 px-2.5 text-xs"
                            disabled={discoveringKeyBizId === biz.id}
                            onClick={() =>
                              void handleDiscoverModels(
                                biz.id,
                                keyProvider,
                                keySecret,
                              )
                            }
                          >
                            {discoveringKeyBizId === biz.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            Đọc Model hỗ trợ
                          </Button>
                          <Button
                            type="submit"
                            size="sm"
                            className="h-8 px-3 text-xs"
                            disabled={savingKey || keySecret.trim().length < 8}
                          >
                            {savingKey ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              "Lưu Key"
                            )}
                          </Button>
                        </div>

                        {discoveredByBizId[biz.id] && (
                          <div className="mt-2 space-y-2.5 rounded-lg border border-indigo-200 bg-indigo-50/40 p-2.5 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/25">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-indigo-900 dark:text-indigo-200">
                                📋 Key hỗ trợ {discoveredByBizId[biz.id]!.models.length} model — Phân bổ riêng từng AI:
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2.5 text-[11px]"
                                disabled={applyingAssignBizId === biz.id}
                                onClick={() =>
                                  void handleApplyDiscoveredAssignments(biz.id)
                                }
                              >
                                {applyingAssignBizId === biz.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3 w-3" />
                                )}
                                Áp dụng cho {discoveredByBizId[biz.id]!.assignments.length} AI
                              </Button>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {discoveredByBizId[biz.id]!.models.slice(0, 8).map((m) => (
                                <span
                                  key={m.id}
                                  title={m.suitability}
                                  className="rounded border border-indigo-200 bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground dark:border-indigo-800"
                                >
                                  {m.id}
                                </span>
                              ))}
                            </div>
                            <div className="max-h-48 overflow-y-auto rounded border border-border bg-background">
                              <table className="w-full text-left text-[11px]">
                                <thead className="sticky top-0 border-b border-border bg-muted/90 text-[10px] uppercase text-muted-foreground">
                                  <tr>
                                    <th className="px-2 py-1.5">AI Agent</th>
                                    <th className="px-2 py-1.5">Model gán riêng</th>
                                    <th className="px-2 py-1.5">Lý do phù hợp</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                  {discoveredByBizId[biz.id]!.assignments.map((a, idx) => (
                                    <tr key={a.agentId}>
                                      <td className="px-2 py-1 font-medium whitespace-nowrap">
                                        {a.name}
                                      </td>
                                      <td className="px-2 py-1">
                                        <select
                                          value={a.recommendedModel}
                                          onChange={(e) => {
                                            const nextModel = e.target.value;
                                            setDiscoveredByBizId((prev) => {
                                              const cur = prev[biz.id];
                                              if (!cur) return prev;
                                              const nextAssign = [...cur.assignments];
                                              nextAssign[idx] = {
                                                ...nextAssign[idx]!,
                                                recommendedModel: nextModel,
                                              };
                                              return {
                                                ...prev,
                                                [biz.id]: {
                                                  ...cur,
                                                  assignments: nextAssign,
                                                },
                                              };
                                            });
                                          }}
                                          className="h-6 rounded border border-input bg-background px-1.5 font-mono text-[10px]"
                                        >
                                          {discoveredByBizId[biz.id]!.models.map((m) => (
                                            <option key={m.id} value={m.id}>
                                              {m.id}
                                            </option>
                                          ))}
                                        </select>
                                      </td>
                                      <td className="px-2 py-1 text-[10px] text-muted-foreground">
                                        {a.reason}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </form>
                    )}
                  </div>

                  {/* Section 2: Per-Business Channels (Page, Website, TikTok) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-muted-foreground">
                        📡 Kênh truyền thông riêng của Doanh nghiệp
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          void switchBusinessAndNavigate(
                            biz.id,
                            isEmbedded
                              ? "/social-accounts?embed=1"
                              : "/social-accounts",
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <Link2 className="h-3 w-3" />
                        Cấu hình kết nối
                      </button>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-3">
                      <div
                        className={`rounded-lg border p-2.5 text-xs ${
                          biz.channels.facebook.connected
                            ? "border-blue-500/40 bg-blue-500/10"
                            : "border-dashed border-border bg-muted/20"
                        }`}
                      >
                        <p className="font-semibold">📘 Facebook Page</p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {biz.channels.facebook.connected
                            ? biz.channels.facebook.displayName
                            : "Chưa kết nối"}
                        </p>
                      </div>

                      <div
                        className={`rounded-lg border p-2.5 text-xs ${
                          biz.channels.website.connected || biz.websiteUrl
                            ? "border-emerald-500/40 bg-emerald-500/10"
                            : "border-dashed border-border bg-muted/20"
                        }`}
                      >
                        <p className="font-semibold">🌐 Website</p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {biz.channels.website.displayName ||
                            biz.websiteUrl ||
                            "Chưa kết nối"}
                        </p>
                      </div>

                      <div
                        className={`rounded-lg border p-2.5 text-xs ${
                          biz.channels.tiktok.connected
                            ? "border-pink-500/40 bg-pink-500/10"
                            : "border-dashed border-border bg-muted/20"
                        }`}
                      >
                        <p className="font-semibold">🎵 TikTok</p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {biz.channels.tiktok.connected
                            ? biz.channels.tiktok.displayName
                            : "Chưa kết nối"}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant={isActive ? "secondary" : "default"}
                      disabled={isSwitching}
                      onClick={() =>
                        void switchBusinessAndNavigate(biz.id, "/", true)
                      }
                    >
                      {isSwitching ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Building2 className="h-3.5 w-3.5" />
                      )}
                      {isActive
                        ? "Đang ở Văn phòng 3D DN này"
                        : "Vào Văn phòng 3D DN này"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSwitching}
                      onClick={() =>
                        void switchBusinessAndNavigate(
                          biz.id,
                          isEmbedded
                            ? "/business-profile?embed=1"
                            : "/business-profile",
                        )
                      }
                    >
                      <Globe className="h-3.5 w-3.5" />
                      Hồ sơ & Sản phẩm
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSwitching}
                      onClick={() =>
                        void switchBusinessAndNavigate(
                          biz.id,
                          isEmbedded
                            ? "/social-accounts?embed=1"
                            : "/social-accounts",
                        )
                      }
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Page / Web / TikTok
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
