"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Eye,
  History,
  Loader2,
  PenTool,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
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
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, zonedLocalDateTimeToIso } from "@/lib/utils";

export interface ContentItemSummary {
  id: string;
  campaignId: string | null;
  ideaId: string | null;
  title: string;
  channel: string;
  status: string;
  currentVersion: number;
  approvedVersion: number | null;
  latestScore: number | null;
  latestVerdict: string | null;
  revisionCount: number;
  maxRevisions: number;
  scheduledAt: string | Date | null;
  updatedAt: string | Date;
}

export interface ContentVersionItem {
  id: string;
  version: number;
  title: string;
  hook: string;
  body: string;
  cta: string;
  hashtags: string[];
  seoMeta: {
    primaryKeyword?: string;
    metaTitle?: string;
    metaDescription?: string;
    slug?: string;
  };
  changeSummary: string;
  createdByType: string;
  createdAt: string | Date;
}

export interface ContentReviewItem {
  id: string;
  contentVersion: number;
  reviewRound: number;
  reviewerType: string;
  totalScore: number;
  criteriaScores: {
    targetAudienceFit: number;
    practicalValue: number;
    engagementHook: number;
    seoPlatformOpt: number;
    conversionPotential: number;
    factualAccuracy: number;
    brandConsistency: number;
  };
  strengths: string[];
  issues: Array<{
    severity: "critical" | "high" | "medium" | "low";
    description: string;
    suggestion: string;
  }>;
  hasCriticalViolation: boolean;
  finalDecision: string;
  createdAt: string | Date;
}

export interface ContentApprovalItem {
  id: string;
  contentVersion: number;
  status: string;
  decisionNote: string;
  decidedAt: string | Date | null;
  createdAt: string | Date;
}

export interface ContentDetailData {
  item: ContentItemSummary;
  versions: ContentVersionItem[];
  reviews: ContentReviewItem[];
  approvals: ContentApprovalItem[];
}

const STATUS_META: Record<
  string,
  {
    label: string;
    variant: "outline" | "secondary" | "warning" | "destructive" | "success" | "default";
  }
> = {
  draft: { label: "Bản nháp", variant: "outline" },
  revise: { label: "Cần sửa", variant: "warning" },
  blocked: { label: "Bị chặn (BLOCKED)", variant: "destructive" },
  needs_manual_review: { label: "Cần xử lý thủ công", variant: "warning" },
  pending_approval: { label: "Chờ phê duyệt", variant: "secondary" },
  approved: { label: "Đã phê duyệt", variant: "success" },
  rejected: { label: "Đã từ chối", variant: "destructive" },
  scheduled: { label: "Đã lên lịch", variant: "default" },
  published: { label: "Đã xuất bản", variant: "success" },
};

const CRITERIA_LABELS: Array<{
  key: keyof ContentReviewItem["criteriaScores"];
  label: string;
  max: number;
}> = [
  { key: "targetAudienceFit", label: "Độ phù hợp khách hàng mục tiêu", max: 20 },
  { key: "practicalValue", label: "Giá trị nội dung & tính thực tế", max: 20 },
  { key: "engagementHook", label: "Hook mở đầu & sức hút tương tác", max: 15 },
  { key: "seoPlatformOpt", label: "Tối ưu nền tảng / On-page SEO", max: 15 },
  { key: "conversionPotential", label: "Tiềm năng chuyển đổi & CTA", max: 15 },
  { key: "factualAccuracy", label: "Độ chính xác & tuân thủ chính sách", max: 10 },
  { key: "brandConsistency", label: "Nhất quán Brand Voice & từ cấm", max: 5 },
];

interface ContentStudioPanelProps {
  workspaceId: string;
  timezone: string;
  canWrite: boolean;
  canRunAi: boolean;
  canReview: boolean;
  canApprove: boolean;
  canSchedule: boolean;
  initialContents: ContentItemSummary[];
  initialSelectedId?: string;
  campaigns: Array<{ id: string; name: string }>;
}

export function ContentStudioPanel({
  workspaceId,
  timezone,
  canWrite,
  canRunAi,
  canReview,
  canApprove,
  canSchedule,
  initialContents,
  initialSelectedId,
  campaigns,
}: ContentStudioPanelProps) {
  const router = useRouter();
  const [contents, setContents] = React.useState(initialContents);
  const [selectedId, setSelectedId] = React.useState<string | null>(
    initialSelectedId ?? initialContents[0]?.id ?? null,
  );
  const [detail, setDetail] = React.useState<ContentDetailData | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);

  const [showCreate, setShowCreate] = React.useState(initialContents.length === 0);
  const [createMode, setCreateMode] = React.useState<"ai" | "manual">(
    canRunAi ? "ai" : "manual",
  );
  const [createChannel, setCreateChannel] = React.useState<
    "facebook" | "tiktok" | "website" | "landing_page"
  >("facebook");
  const [createCampaignId, setCreateCampaignId] = React.useState("");
  const [createTitle, setCreateTitle] = React.useState("");
  const [createPrompt, setCreatePrompt] = React.useState("");
  const [createHook, setCreateHook] = React.useState("");
  const [createBody, setCreateBody] = React.useState("");
  const [createCta, setCreateCta] = React.useState("");
  const [createHashtags, setCreateHashtags] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  const [activeTab, setActiveTab] = React.useState<
    "editor" | "preview" | "quality" | "approval"
  >("editor");
  const [previewChannel, setPreviewChannel] = React.useState<
    "facebook" | "tiktok" | "website"
  >("facebook");

  // Editor state synced with latest version
  const [editTitle, setEditTitle] = React.useState("");
  const [editHook, setEditHook] = React.useState("");
  const [editBody, setEditBody] = React.useState("");
  const [editCta, setEditCta] = React.useState("");
  const [editHashtags, setEditHashtags] = React.useState("");
  const [editChangeSummary, setEditChangeSummary] = React.useState("");
  const [savingVersion, setSavingVersion] = React.useState(false);

  const [reviewing, setReviewing] = React.useState(false);
  const [revising, setRevising] = React.useState(false);
  const [approvalNote, setApprovalNote] = React.useState("");
  const [approving, setApproving] = React.useState(false);
  const [scheduleDatetime, setScheduleDatetime] = React.useState("");
  const [scheduling, setScheduling] = React.useState(false);

  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const detailSeqRef = React.useRef(0);
  const detailAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    setContents(initialContents);
  }, [initialContents]);

  const loadDetail = React.useCallback(
    async (id: string) => {
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const reqSeq = ++detailSeqRef.current;

      setDetailLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/contents/${id}`,
          { signal: controller.signal },
        );
        const json = (await res.json()) as {
          data?: ContentDetailData;
          error?: { message?: string };
        };
        if (reqSeq !== detailSeqRef.current) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Không thể tải chi tiết bài viết.");
          return;
        }
        setDetail(json.data);
        syncItemInList(json.data.item);
        const latest = json.data.versions[0];
        if (latest) {
          setEditTitle(latest.title);
          setEditHook(latest.hook);
          setEditBody(latest.body);
          setEditCta(latest.cta);
          setEditHashtags(latest.hashtags.join(", "));
          setEditChangeSummary("");
        }
        const ch = json.data.item.channel;
        setPreviewChannel(
          ch === "tiktok" ? "tiktok" : ch === "website" || ch === "landing_page" ? "website" : "facebook",
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqSeq !== detailSeqRef.current) return;
        setError("Lỗi kết nối khi tải chi tiết bài viết.");
      } finally {
        if (reqSeq === detailSeqRef.current) {
          setDetailLoading(false);
        }
      }
    },
    [workspaceId],
  );

  React.useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      detailAbortRef.current?.abort();
      setDetail(null);
    }
    return () => {
      detailAbortRef.current?.abort();
    };
  }, [selectedId, loadDetail]);

  function syncItemInList(updated: ContentItemSummary) {
    setContents((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      return exists
        ? prev.map((c) => (c.id === updated.id ? updated : c))
        : [updated, ...prev];
    });
  }

  async function handleCreateContent(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccess(null);
    try {
      const payload =
        createMode === "ai"
          ? {
              mode: "ai",
              channel: createChannel,
              campaignId: createCampaignId || null,
              title: createTitle.trim() || undefined,
              prompt: createPrompt.trim(),
            }
          : {
              mode: "manual",
              channel: createChannel,
              campaignId: createCampaignId || null,
              title: createTitle.trim(),
              hook: createHook.trim(),
              body: createBody.trim(),
              cta: createCta.trim(),
              hashtags: createHashtags
                .split(",")
                .map((h) => h.trim())
                .filter(Boolean),
            };

      const res = await fetch(`/api/v1/workspaces/${workspaceId}/contents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        data?: { item: ContentItemSummary };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể tạo bài viết.");
        return;
      }
      syncItemInList(json.data.item);
      setSelectedId(json.data.item.id);
      setShowCreate(false);
      setCreateTitle("");
      setCreatePrompt("");
      setCreateHook("");
      setCreateBody("");
      setCreateCta("");
      setCreateHashtags("");
      setSuccess(
        createMode === "ai"
          ? "AI đã sinh bài viết mới (v1). Bạn có thể chỉnh sửa hoặc chạy Quality Gate 100 điểm."
          : "Đã tạo bài viết thủ công (v1).",
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi tạo bài viết.");
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSavingVersion(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${detail.item.id}/versions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: editTitle,
            hook: editHook,
            body: editBody,
            cta: editCta,
            hashtags: editHashtags
              .split(",")
              .map((h) => h.trim())
              .filter(Boolean),
            changeSummary: editChangeSummary.trim() || "Chỉnh sửa thủ công trong Studio",
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { item: ContentItemSummary; version: ContentVersionItem };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể lưu phiên bản mới.");
        return;
      }
      syncItemInList(json.data.item);
      setSuccess(
        `Đã lưu phiên bản v${json.data.version.version}. Trạng thái chuyển về Bản nháp để kiểm định lại.`,
      );
      await loadDetail(detail.item.id);
    } catch {
      setError("Lỗi kết nối khi lưu phiên bản.");
    } finally {
      setSavingVersion(false);
    }
  }

  async function handleRunQualityGate() {
    if (!detail) return;
    setReviewing(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${detail.item.id}/review`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        data?: { item: ContentItemSummary; review: ContentReviewItem };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể chạy Quality Gate.");
        return;
      }
      syncItemInList(json.data.item);
      setActiveTab("quality");
      setSuccess(
        `Quality Gate hoàn tất: ${json.data.review.totalScore}/100 điểm — Kết luận: ${json.data.review.finalDecision}.`,
      );
      await loadDetail(detail.item.id);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi chạy Quality Gate.");
    } finally {
      setReviewing(false);
    }
  }

  async function handleAiRevise() {
    if (!detail) return;
    setRevising(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${detail.item.id}/revise`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        data?: {
          escalatedToManualReview: boolean;
          item: ContentItemSummary;
          review: ContentReviewItem | null;
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể chạy vòng chỉnh sửa AI.");
        return;
      }
      syncItemInList(json.data.item);
      if (json.data.escalatedToManualReview) {
        setSuccess(
          "Bài viết đã đạt giới hạn tối đa 5 vòng tự chỉnh sửa -> chuyển trạng thái NEEDS_MANUAL_REVIEW để biên tập viên xử lý thủ công.",
        );
      } else {
        setSuccess(
          `AI đã chỉnh sửa sang v${json.data.item.currentVersion} và tự kiểm định lại (${json.data.review?.totalScore ?? "—"}/100 điểm).`,
        );
      }
      setActiveTab("quality");
      await loadDetail(detail.item.id);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi chạy AI Revise.");
    } finally {
      setRevising(false);
    }
  }

  async function handleApprovalDecision(decision: "approve" | "reject") {
    if (!detail) return;
    setApproving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${detail.item.id}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision, note: approvalNote }),
        },
      );
      const json = (await res.json()) as {
        data?: { item: ContentItemSummary };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể ghi nhận quyết định phê duyệt.");
        return;
      }
      syncItemInList(json.data.item);
      setApprovalNote("");
      setSuccess(
        decision === "approve"
          ? `Đã PHÊ DUYỆT phiên bản v${json.data.item.approvedVersion}! Bạn có thể lên lịch xuất bản ngay.`
          : "Đã TỪ CHỐI bài viết và ghi nhật ký kiểm toán.",
      );
      await loadDetail(detail.item.id);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi phê duyệt.");
    } finally {
      setApproving(false);
    }
  }

  async function handleQuickSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !scheduleDatetime) return;
    const iso = zonedLocalDateTimeToIso(scheduleDatetime, timezone);
    if (!iso) {
      setError("Thời điểm xuất bản không hợp lệ.");
      return;
    }
    setScheduling(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/calendar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentItemId: detail.item.id,
          scheduledFor: iso,
          timezone,
          notes: "Lên lịch trực tiếp từ Content Studio",
        }),
      });
      const json = (await res.json()) as {
        data?: { entry: { id: string } };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể lên lịch đăng bài.");
        return;
      }
      setScheduleDatetime("");
      setSuccess("Đã lên lịch xuất bản thành công vào Lịch đăng bài!");
      await loadDetail(detail.item.id);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi lên lịch đăng bài.");
    } finally {
      setScheduling(false);
    }
  }

  const latestReview = detail?.reviews[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <PenTool className="h-6 w-6 text-primary" />
            Content Studio & Quality Gate
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sản xuất nội dung đa nền tảng, quản lý phiên bản, kiểm định Quality
            Gate 100 điểm, vòng tự sửa giới hạn 5 lần và phê duyệt bắt buộc bởi
            con người.
          </p>
        </div>
        {canWrite && (
          <Button onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" />
            {showCreate ? "Đóng form tạo bài" : "Tạo bài viết mới"}
          </Button>
        )}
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

      {showCreate && canWrite && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Tạo bài viết mới</CardTitle>
                <CardDescription>
                  Chọn sinh nội dung bằng AI (Writer/Copywriter/Video Creator)
                  hoặc soạn thảo thủ công.
                </CardDescription>
              </div>
              <div className="flex gap-1.5">
                {canRunAi && (
                  <Button
                    type="button"
                    size="sm"
                    variant={createMode === "ai" ? "default" : "outline"}
                    onClick={() => setCreateMode("ai")}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Sinh bằng AI
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant={createMode === "manual" ? "default" : "outline"}
                  onClick={() => setCreateMode("manual")}
                >
                  Soạn thủ công
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateContent} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Kênh xuất bản</Label>
                  <select
                    value={createChannel}
                    onChange={(e) =>
                      setCreateChannel(
                        e.target.value as
                          | "facebook"
                          | "tiktok"
                          | "website"
                          | "landing_page",
                      )
                    }
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="facebook">Facebook Post</option>
                    <option value="tiktok">TikTok Video Script</option>
                    <option value="website">Website / SEO Blog</option>
                    <option value="landing_page">Landing Page Copy</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Chiến dịch (tùy chọn)</Label>
                  <select
                    value={createCampaignId}
                    onChange={(e) => setCreateCampaignId(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">— Không gắn chiến dịch —</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Tiêu đề {createMode === "manual" ? "*" : "(tùy chọn)"}</Label>
                  <Input
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder="VD: 5 cách tự động hóa chăm sóc khách hàng cho SMEs"
                    required={createMode === "manual"}
                  />
                </div>
              </div>

              {createMode === "ai" ? (
                <div className="space-y-1.5">
                  <Label>Yêu cầu (Prompt) cho AI Agent *</Label>
                  <Textarea
                    rows={3}
                    value={createPrompt}
                    onChange={(e) => setCreatePrompt(e.target.value)}
                    placeholder="Mô tả chủ đề, insight khách hàng, lợi ích chính và mục tiêu chuyển đổi..."
                    required
                    minLength={3}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>Hook mở đầu</Label>
                    <Input
                      value={createHook}
                      onChange={(e) => setCreateHook(e.target.value)}
                      placeholder="Câu mở đầu giữ chân người đọc trong 3 giây đầu..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Nội dung chính *</Label>
                    <Textarea
                      rows={5}
                      value={createBody}
                      onChange={(e) => setCreateBody(e.target.value)}
                      placeholder="Nội dung chi tiết tối thiểu 20 ký tự..."
                      required
                      minLength={20}
                    />
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Lời kêu gọi hành động (CTA)</Label>
                      <Input
                        value={createCta}
                        onChange={(e) => setCreateCta(e.target.value)}
                        placeholder="VD: Nhắn tin ngay để nhận bản demo miễn phí"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Hashtags (phân cách bằng dấu phẩy)</Label>
                      <Input
                        value={createHashtags}
                        onChange={(e) => setCreateHashtags(e.target.value)}
                        placeholder="#AIMarketing, #SMEs, #TangTruong"
                      />
                    </div>
                  </div>
                </div>
              )}

              <Button type="submit" disabled={creating}>
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {createMode === "ai" ? "Sinh nội dung bằng AI" : "Lưu bài viết"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Danh sách nội dung ({contents.length})
          </h2>
          {contents.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Chưa có bài viết nào trong workspace.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2 max-h-[720px] overflow-y-auto pr-1">
              {contents.map((item) => {
                const st = STATUS_META[item.status] ?? {
                  label: item.status,
                  variant: "outline" as const,
                };
                const isSelected = selectedId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                      isSelected
                        ? "border-primary bg-accent/60"
                        : "border-border bg-card hover:bg-muted/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium line-clamp-2">
                        {item.title}
                      </p>
                      {item.latestScore !== null && (
                        <Badge
                          variant={
                            item.latestScore >= 85
                              ? "success"
                              : item.latestVerdict === "BLOCKED"
                                ? "destructive"
                                : "warning"
                          }
                        >
                          {item.latestScore}đ
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">{item.channel}</Badge>
                      <Badge variant={st.variant}>{st.label}</Badge>
                      <span className="text-[11px] text-muted-foreground">
                        v{item.currentVersion}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail Workspace */}
        <div className="lg:col-span-8">
          {detailLoading ? (
            <Card>
              <CardContent className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tải chi tiết bài viết...
              </CardContent>
            </Card>
          ) : !detail ? (
            <Card>
              <CardContent className="py-16 text-center text-sm text-muted-foreground">
                Chọn một bài viết bên trái hoặc tạo mới để bắt đầu.
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">{detail.item.title}</CardTitle>
                    <CardDescription className="mt-1 flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{detail.item.channel}</Badge>
                      <Badge
                        variant={
                          (STATUS_META[detail.item.status] ?? { variant: "outline" })
                            .variant
                        }
                      >
                        {(STATUS_META[detail.item.status] ?? { label: detail.item.status }).label}
                      </Badge>
                      <span>Phiên bản hiện tại: v{detail.item.currentVersion}</span>
                      {detail.item.approvedVersion !== null && (
                        <Badge variant="success">
                          Đã duyệt v{detail.item.approvedVersion}
                        </Badge>
                      )}
                      <span>
                        • Vòng AI sửa: {detail.item.revisionCount}/
                        {detail.item.maxRevisions}
                      </span>
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canReview && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleRunQualityGate}
                        disabled={reviewing}
                      >
                        {reviewing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        )}
                        Chạy Quality Gate
                      </Button>
                    )}
                    {canWrite && canRunAi && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={handleAiRevise}
                        disabled={revising}
                      >
                        {revising ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        AI Tự Chỉnh Sửa ({detail.item.revisionCount}/
                        {detail.item.maxRevisions})
                      </Button>
                    )}
                  </div>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap gap-1 border-b border-border pt-1">
                  {[
                    { id: "editor", label: "Soạn thảo & Phiên bản", icon: History },
                    { id: "preview", label: "Xem trước nền tảng", icon: Eye },
                    {
                      id: "quality",
                      label: `Quality Gate (${detail.item.latestScore ?? "—"}đ)`,
                      icon: ShieldCheck,
                    },
                    { id: "approval", label: "Phê duyệt & Lên lịch", icon: CheckCircle2 },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() =>
                          setActiveTab(
                            tab.id as "editor" | "preview" | "quality" | "approval",
                          )
                        }
                        className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                          activeTab === tab.id
                            ? "border-primary text-primary"
                            : "border-transparent text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {activeTab === "editor" && (
                  <div className="space-y-5">
                    <form onSubmit={handleSaveVersion} className="space-y-3">
                      <div className="space-y-1.5">
                        <Label>Tiêu đề</Label>
                        <Input
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          disabled={!canWrite}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Hook mở đầu</Label>
                        <Input
                          value={editHook}
                          onChange={(e) => setEditHook(e.target.value)}
                          disabled={!canWrite}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Nội dung chính</Label>
                        <Textarea
                          rows={8}
                          value={editBody}
                          onChange={(e) => setEditBody(e.target.value)}
                          disabled={!canWrite}
                          required
                        />
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label>CTA</Label>
                          <Input
                            value={editCta}
                            onChange={(e) => setEditCta(e.target.value)}
                            disabled={!canWrite}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Hashtags</Label>
                          <Input
                            value={editHashtags}
                            onChange={(e) => setEditHashtags(e.target.value)}
                            disabled={!canWrite}
                          />
                        </div>
                      </div>
                      {canWrite && (
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <Input
                            className="max-w-xs"
                            value={editChangeSummary}
                            onChange={(e) => setEditChangeSummary(e.target.value)}
                            placeholder="Ghi chú thay đổi cho phiên bản mới..."
                          />
                          <Button type="submit" disabled={savingVersion}>
                            {savingVersion && (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            )}
                            Lưu phiên bản v{detail.item.currentVersion + 1}
                          </Button>
                        </div>
                      )}
                    </form>

                    <div className="border-t border-border pt-4 space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Lịch sử phiên bản ({detail.versions.length})
                      </h3>
                      <ul className="divide-y divide-border text-xs">
                        {detail.versions.map((ver) => (
                          <li
                            key={ver.id}
                            className="flex items-center justify-between py-2"
                          >
                            <div>
                              <span className="font-semibold">v{ver.version}</span>{" "}
                              — {ver.changeSummary}{" "}
                              <Badge variant="outline" className="ml-1">
                                {ver.createdByType}
                              </Badge>
                            </div>
                            <span className="text-muted-foreground">
                              {formatDateTime(ver.createdAt, timezone)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}

                {activeTab === "preview" && (
                  <div className="space-y-4">
                    <div className="flex gap-2">
                      {(["facebook", "tiktok", "website"] as const).map((ch) => (
                        <Button
                          key={ch}
                          size="sm"
                          variant={previewChannel === ch ? "default" : "outline"}
                          onClick={() => setPreviewChannel(ch)}
                        >
                          {ch === "facebook"
                            ? "Facebook Feed"
                            : ch === "tiktok"
                              ? "TikTok Script"
                              : "Website Article"}
                        </Button>
                      ))}
                    </div>

                    {previewChannel === "facebook" && (
                      <div className="mx-auto max-w-lg rounded-xl border border-border bg-background p-4 shadow-sm space-y-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                            AI
                          </div>
                          <div>
                            <p className="text-sm font-semibold">Trang Thương Hiệu</p>
                            <p className="text-[11px] text-muted-foreground">
                              Vừa xong • Công khai
                            </p>
                          </div>
                        </div>
                        {editHook && (
                          <p className="text-sm font-semibold">{editHook}</p>
                        )}
                        <p className="whitespace-pre-wrap text-sm leading-relaxed">
                          {editBody}
                        </p>
                        {editCta && (
                          <p className="text-sm font-medium text-primary">
                            👉 {editCta}
                          </p>
                        )}
                        {editHashtags && (
                          <p className="text-xs text-blue-600 dark:text-blue-400">
                            {editHashtags}
                          </p>
                        )}
                      </div>
                    )}

                    {previewChannel === "tiktok" && (
                      <div className="mx-auto max-w-sm rounded-2xl border-2 border-zinc-800 bg-zinc-950 p-5 text-zinc-100 space-y-3">
                        <Badge variant="warning">Kịch bản Video • SCRIPT_ONLY</Badge>
                        <p className="text-xs uppercase tracking-wider text-zinc-400">
                          Hook 3 giây đầu
                        </p>
                        <p className="text-sm font-bold text-amber-300">
                          {editHook || editTitle}
                        </p>
                        <div className="max-h-72 overflow-y-auto rounded-lg bg-zinc-900 p-3 text-xs whitespace-pre-wrap leading-relaxed">
                          {editBody}
                        </div>
                        {editCta && (
                          <p className="text-xs font-semibold text-emerald-400">
                            CTA: {editCta}
                          </p>
                        )}
                        {editHashtags && (
                          <p className="text-[11px] text-sky-400">{editHashtags}</p>
                        )}
                      </div>
                    )}

                    {previewChannel === "website" && (
                      <article className="rounded-xl border border-border bg-background p-6 space-y-3">
                        <h2 className="text-xl font-bold">{editTitle}</h2>
                        {editHook && (
                          <p className="text-base font-medium text-muted-foreground">
                            {editHook}
                          </p>
                        )}
                        <div className="whitespace-pre-wrap text-sm leading-7">
                          {editBody}
                        </div>
                        {editCta && (
                          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm font-medium">
                            {editCta}
                          </div>
                        )}
                      </article>
                    )}
                  </div>
                )}

                {activeTab === "quality" && (
                  <div className="space-y-4">
                    {detail.item.status === "needs_manual_review" && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                        <strong>Cần xử lý thủ công (NEEDS_MANUAL_REVIEW):</strong>{" "}
                        Bài viết đã đạt giới hạn {detail.item.maxRevisions} vòng
                        chỉnh sửa tự động. Vui lòng biên tập thủ công ở tab Soạn
                        thảo rồi chạy lại Quality Gate.
                      </div>
                    )}

                    {!latestReview ? (
                      <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                        Bài viết chưa được chấm điểm Quality Gate 100 điểm. Hãy
                        nhấn <strong>Chạy Quality Gate</strong> ở góc trên.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-4">
                          <div>
                            <p className="text-xs text-muted-foreground">
                              Điểm Quality Gate (v{latestReview.contentVersion} •
                              Vòng #{latestReview.reviewRound})
                            </p>
                            <p className="text-3xl font-bold">
                              {latestReview.totalScore}
                              <span className="text-base font-normal text-muted-foreground">
                                /100
                              </span>
                            </p>
                          </div>
                          <div className="text-right space-y-1">
                            <Badge
                              variant={
                                latestReview.finalDecision === "PASS"
                                  ? "success"
                                  : latestReview.finalDecision === "BLOCKED"
                                    ? "destructive"
                                    : "warning"
                              }
                            >
                              {latestReview.finalDecision}
                            </Badge>
                            <p className="text-xs text-muted-foreground">
                              Ngưỡng đạt: &ge; 85 điểm &amp; 0 lỗi High/Critical
                            </p>
                          </div>
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {CRITERIA_LABELS.map((c) => {
                            const val = latestReview.criteriaScores[c.key] ?? 0;
                            const pct = Math.min(100, Math.round((val / c.max) * 100));
                            return (
                              <div
                                key={c.key}
                                className="rounded-lg border border-border p-3 space-y-1.5"
                              >
                                <div className="flex justify-between text-xs">
                                  <span className="font-medium">{c.label}</span>
                                  <span className="font-semibold">
                                    {val}/{c.max}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                  <div
                                    className="h-full bg-primary"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {latestReview.strengths.length > 0 && (
                          <div className="space-y-1.5">
                            <h4 className="text-xs font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                              Điểm mạnh
                            </h4>
                            <ul className="list-disc pl-5 text-sm space-y-1">
                              {latestReview.strengths.map((s, i) => (
                                <li key={i}>{s}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {latestReview.issues.length > 0 && (
                          <div className="space-y-2">
                            <h4 className="text-xs font-semibold uppercase text-red-700 dark:text-red-400">
                              Vấn đề cần khắc phục ({latestReview.issues.length})
                            </h4>
                            <div className="space-y-2">
                              {latestReview.issues.map((iss, i) => (
                                <div
                                  key={i}
                                  className="rounded-lg border border-border p-3 text-sm space-y-1"
                                >
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        iss.severity === "critical" ||
                                        iss.severity === "high"
                                          ? "destructive"
                                          : "warning"
                                      }
                                    >
                                      {iss.severity.toUpperCase()}
                                    </Badge>
                                    <span className="font-medium">
                                      {iss.description}
                                    </span>
                                  </div>
                                  <p className="text-xs text-muted-foreground">
                                    Gợi ý sửa: {iss.suggestion}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "approval" && (
                  <div className="space-y-5">
                    <div className="rounded-lg border border-border p-4 space-y-3">
                      <h3 className="text-sm font-semibold">
                        Cổng phê duyệt bắt buộc bởi con người (Approval Gate)
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Chỉ người dùng có quyền <code>content:approve</code> mới
                        được duyệt bài. Hệ thống chặn duyệt các bài đang bị{" "}
                        <code>BLOCKED</code> hoặc chưa qua Quality Gate.
                      </p>

                      {canApprove ? (
                        <div className="space-y-3">
                          <Textarea
                            rows={2}
                            value={approvalNote}
                            onChange={(e) => setApprovalNote(e.target.value)}
                            placeholder="Ghi chú phê duyệt hoặc lý do từ chối..."
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button
                              onClick={() => handleApprovalDecision("approve")}
                              disabled={
                                approving ||
                                detail.item.status !== "pending_approval"
                              }
                            >
                              <ThumbsUp className="h-4 w-4" />
                              Phê duyệt v{detail.item.currentVersion}
                            </Button>
                            <Button
                              variant="destructive"
                              onClick={() => handleApprovalDecision("reject")}
                              disabled={approving}
                            >
                              <ThumbsDown className="h-4 w-4" />
                              Từ chối
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-700 dark:text-amber-300">
                          Vai trò hiện tại của bạn không có quyền{" "}
                          <code>content:approve</code>.
                        </p>
                      )}
                    </div>

                    {canSchedule &&
                      (detail.item.status === "approved" ||
                        detail.item.status === "scheduled") &&
                      detail.item.approvedVersion !== null && (
                        <form
                          onSubmit={handleQuickSchedule}
                          className="rounded-lg border border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30 p-4 space-y-3"
                        >
                          <div className="flex items-center gap-2 text-sm font-semibold">
                            <CalendarDays className="h-4 w-4 text-emerald-600" />
                            Lên lịch xuất bản phiên bản đã duyệt v
                            {detail.item.approvedVersion}
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <Input
                              type="datetime-local"
                              value={scheduleDatetime}
                              onChange={(e) => setScheduleDatetime(e.target.value)}
                              required
                              className="max-w-xs"
                            />
                            <Button type="submit" disabled={scheduling}>
                              {scheduling && (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              )}
                              Đưa vào Lịch đăng bài ({timezone})
                            </Button>
                          </div>
                        </form>
                      )}

                    {detail.approvals.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase text-muted-foreground">
                          Lịch sử phê duyệt
                        </h4>
                        <ul className="divide-y divide-border text-xs">
                          {detail.approvals.map((ap) => (
                            <li
                              key={ap.id}
                              className="flex items-center justify-between py-2"
                            >
                              <div>
                                <Badge variant="outline">v{ap.contentVersion}</Badge>{" "}
                                <strong className="ml-1 uppercase">{ap.status}</strong>
                                {ap.decisionNote && ` — ${ap.decisionNote}`}
                              </div>
                              <span className="text-muted-foreground">
                                {formatDateTime(
                                  ap.decidedAt ?? ap.createdAt,
                                  timezone,
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
