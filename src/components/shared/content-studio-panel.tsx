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
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, zonedLocalDateTimeToIso } from "@/lib/utils";
import { CmsMediaUploader } from "@/components/shared/cms-media-uploader";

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
    cmsUpdateTarget?: {
      integrationId: string;
      collection: string;
      action?: "create" | "update";
      targetId?: string | number;
      slug?: string;
      siteName?: string;
      proposedData?: Record<string, unknown>;
    };
    visualBrief?: {
      agentSlug: "visual-designer" | "thumbnail-designer";
      agentName: string;
      decisionSummary: string;
      summary: string;
      keyPoints: string[];
      recommendedActions: Array<{
        priority: "high" | "medium" | "low";
        action: string;
        expectedOutcome: string;
      }>;
      executionId?: string;
      imageUrl?: string;
      imageSource?: "ai_imagen" | "brand_compositor";
      imagePrompt?: string;
      imageNote?: string;
    };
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
  const [renderedVideos, setRenderedVideos] = React.useState<
    Record<string, { id: string; videoUrl: string; durationSec?: number }>
  >({});
  const [workspaceVideos, setWorkspaceVideos] = React.useState<
    Array<{ id: string; title: string; videoUrl: string; durationSec?: number }>
  >([]);
  const [brandPhotoUrls, setBrandPhotoUrls] = React.useState<string[]>([]);
  const [brokenBrandPhotoUrls, setBrokenBrandPhotoUrls] = React.useState<
    Record<string, boolean>
  >({});
  const [brandPhotoIndex, setBrandPhotoIndex] = React.useState(0);
  const [renderingVideo, setRenderingVideo] = React.useState(false);
  const [generatingImage, setGeneratingImage] = React.useState(false);

  async function handleGeneratePostImage(contentId: string) {
    setGeneratingImage(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${contentId}/generate-image`,
        { method: "POST" },
      );
      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(json?.error?.message ?? "Không thể tạo hình ảnh bài viết.");
        return;
      }
      await loadDetail(contentId);
      setSuccess("Đã tạo và đính kèm ảnh thiết kế vào bài viết.");
    } catch {
      setError("Lỗi kết nối khi tạo hình ảnh.");
    } finally {
      setGeneratingImage(false);
    }
  }

  React.useEffect(() => {
    let active = true;
    Promise.all([
      fetch(`/api/v1/workspaces/${workspaceId}/videos`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/v1/workspaces/${workspaceId}/brand-media`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([vidJson, mediaJson]) => {
      if (!active) return;
      const videos = (
        vidJson as {
          data?: {
            videos?: Array<{
              id: string;
              title: string;
              videoUrl: string;
              durationSec?: number;
            }>;
          };
        } | null
      )?.data?.videos;
      if (Array.isArray(videos)) {
        setWorkspaceVideos(videos);
      }
      const urls = (mediaJson as { data?: { urls?: string[] } } | null)?.data
        ?.urls;
      if (Array.isArray(urls)) {
        setBrandPhotoUrls(urls);
      }
    });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  function parseScenesFromScript(
    bodyText: string,
    hookText: string,
    ctaText: string,
    titleText: string,
  ) {
    const blocks = bodyText
      .split(/\n(?=\[?Cảnh\s+\d+)/i)
      .map((b) => b.trim())
      .filter((b) => b.length > 0 && !b.startsWith("[TRẠNG THÁI"));

    const parsed = blocks
      .map((block, idx) => {
        const durMatch = /(\d+)\s*s/i.exec(block);
        const visualMatch = /(?:Hình ảnh|Góc quay)\s*:\s*([^\n]+)/i.exec(block);
        const dialogueMatch = /Lời thoại\s*:\s*([^\n]+)/i.exec(block);
        const textMatch = /(?:Chữ nổi|Text màn hình)\s*:\s*([^\n]+)/i.exec(block);
        const dialogue =
          (dialogueMatch?.[1] ?? block.replace(/\[?Cảnh\s+\d+[^\n]*/i, ""))
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 450);
        return {
          sceneNumber: idx + 1,
          durationSec: Math.min(12, Math.max(3, Number(durMatch?.[1] ?? 5))),
          visualShot: (visualMatch?.[1] ?? `Cảnh ${idx + 1}`).trim().slice(0, 350),
          dialogue: dialogue.length >= 2 ? dialogue : titleText.slice(0, 120),
          onScreenText: (textMatch?.[1] ?? dialogue).trim().slice(0, 120),
          imageUrl: "",
        };
      })
      .filter((s) => s.dialogue.length >= 2);

    if (parsed.length >= 2) return parsed.slice(0, 8);

    const fallbackHook = (hookText || titleText || "Bí quyết thực chiến hôm nay").slice(0, 420);
    const fallbackMid = (bodyText.replace(/\s+/g, " ").trim() || titleText).slice(0, 420);
    const fallbackCta = (ctaText || "Nhắn tin ngay để nhận tư vấn miễn phí!").slice(0, 420);
    return [
      {
        sceneNumber: 1,
        durationSec: 4,
        visualShot: "Hook 3 giây đầu",
        dialogue: fallbackHook,
        onScreenText: fallbackHook.slice(0, 90),
        imageUrl: "",
      },
      {
        sceneNumber: 2,
        durationSec: 6,
        visualShot: "Nội dung chính",
        dialogue: fallbackMid,
        onScreenText: titleText.slice(0, 90),
        imageUrl: "",
      },
      {
        sceneNumber: 3,
        durationSec: 4,
        visualShot: "Chốt CTA",
        dialogue: fallbackCta,
        onScreenText: fallbackCta.slice(0, 90),
        imageUrl: "",
      },
    ];
  }

  async function handleRenderVideoHere() {
    if (!detail || renderingVideo) return;
    setRenderingVideo(true);
    setError(null);
    setSuccess(null);
    try {
      const scenes = parseScenesFromScript(
        editBody,
        editHook,
        editCta,
        editTitle || detail.item.title,
      );
      const tags = editHashtags
        .split(/[,\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith("#") ? t : `#${t}`))
        .slice(0, 10);

      const res = await fetch(`/api/v1/workspaces/${workspaceId}/videos/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: (editTitle || detail.item.title).slice(0, 140),
          platform: "tiktok",
          voiceId: "vi-VN-HoaiMyNeural",
          bgMusicEnabled: true,
          brandName: "AI Marketing OS",
          hookFirst3Seconds: (editHook || editTitle).slice(0, 200),
          caption: `${editTitle}\n\n${editHook}`.slice(0, 1200),
          hashtags: tags.length > 0 ? tags : ["#tiktok", "#reels"],
          cta: editCta.slice(0, 180),
          scenes,
        }),
      });
      const json = (await res.json()) as {
        data?: { video?: { id: string; videoUrl: string; durationSec?: number } };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.video) {
        setError(json.error?.message ?? "Không thể dựng video .MP4 lúc này.");
        return;
      }
      const vid = json.data.video;
      const vidRecord = {
        id: vid.id,
        title: (editTitle || detail.item.title).slice(0, 140),
        videoUrl: vid.videoUrl,
        durationSec: vid.durationSec,
      };
      setRenderedVideos((prev) => ({
        ...prev,
        [detail.item.id]: vidRecord,
      }));
      setWorkspaceVideos((prev) => [vidRecord, ...prev]);
      setSuccess(
        `🎬 Đã dựng xong Video .MP4 9:16 (${vid.durationSec ?? "?"}s) có giọng đọc tiếng Việt & phụ đề CapCut! Bạn có thể bấm Play xem ngay bên dưới.`,
      );
    } catch {
      setError("Lỗi kết nối khi dựng Video .MP4.");
    } finally {
      setRenderingVideo(false);
    }
  }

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

  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [duplicating, setDuplicating] = React.useState(false);

  async function handleDuplicateAsDraft() {
    if (!detail || duplicating) return;
    const latestVer = detail.versions[0];
    if (!latestVer) return;
    setDuplicating(true);
    setError(null);
    setSuccess(null);
    try {
      const prevMeta = latestVer.seoMeta ?? {};
      const nextSeoMeta: Record<string, unknown> = { ...prevMeta };
      // If duplicating a CMS record (or deleted blog post), strip targetId so it creates a fresh record instead of PATCHing a deleted ID
      if (prevMeta.cmsUpdateTarget) {
        const col = prevMeta.cmsUpdateTarget.collection?.trim().toLowerCase();
        if (col && !["blog_posts", "posts", "news"].includes(col)) {
          nextSeoMeta.cmsUpdateTarget = {
            integrationId: prevMeta.cmsUpdateTarget.integrationId,
            collection: col,
            action: "create",
            siteName: prevMeta.cmsUpdateTarget.siteName,
            proposedData: prevMeta.cmsUpdateTarget.proposedData,
          };
        } else {
          delete nextSeoMeta.cmsUpdateTarget;
        }
      }

      const res = await fetch(`/api/v1/workspaces/${workspaceId}/contents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "manual",
          channel: detail.item.channel,
          campaignId: detail.item.campaignId ?? undefined,
          title: latestVer.title,
          hook: latestVer.hook,
          body: latestVer.body,
          cta: latestVer.cta,
          hashtags: latestVer.hashtags,
          seoMeta: nextSeoMeta,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { item: ContentItemSummary };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data?.item) {
        setError(json?.error?.message ?? "Không thể nhân bản bài viết.");
        return;
      }
      const newItem = json.data.item;
      setContents((prev) => [newItem, ...prev]);
      setSelectedId(newItem.id);
      setActiveTab("editor");
      setSuccess(
        `📋 Đã nhân bản thành bản nháp mới "${newItem.title}" — bạn có thể chạy Quality Gate, duyệt và đăng lại ngay!`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi nhân bản bài viết.");
    } finally {
      setDuplicating(false);
    }
  }
  const [cleaningRejected, setCleaningRejected] = React.useState(false);
  const [publishingWebsiteNow, setPublishingWebsiteNow] = React.useState(false);
  const [websiteThumbnailUrl, setWebsiteThumbnailUrl] = React.useState("");
  const [uploadingThumbnail, setUploadingThumbnail] = React.useState(false);
  const [applyWebsiteLogo, setApplyWebsiteLogo] = React.useState(true);
  const [copiedGeminiPrompt, setCopiedGeminiPrompt] = React.useState(false);
  const [cmsExtraMediaFields, setCmsExtraMediaFields] = React.useState<
    Record<string, unknown>
  >({});
  const [hasCmsMediaSchema, setHasCmsMediaSchema] = React.useState(false);
  const [uploadedThumbInfo, setUploadedThumbInfo] = React.useState<{
    previewUrl: string;
    dataUri: string;
    sizeKb: number;
    logoApplied: boolean;
  } | null>(null);

  function buildGeminiSeoImagePrompt(): string {
    if (!detail) return "";
    const latestVer = detail.versions[0];
    const existing = latestVer?.seoMeta?.visualBrief?.imagePrompt?.trim();
    const baseScene = existing
      ? existing.replace(/strictly no text.*$/i, "").trim()
      : `Photorealistic modern editorial photography illustrating "${detail.item.title}"${latestVer?.hook ? ` — ${latestVer.hook.slice(0, 160)}` : ""}, bright natural lighting, realistic Vietnamese workspace/environment, DSLR 35mm shallow depth of field.`;
    return [
      `Create a high-converting Website Blog Hero Thumbnail (16:9 landscape aspect ratio, 1200x675px, clean web-optimized composition for lightweight WebP SEO export).`,
      `Scene: ${baseScene}`,
      `Composition rules: Keep the top-left corner clean and uncluttered (reserved space for official brand logo overlay). Balanced contrast, sharp focal point, modern premium tech/editorial color palette.`,
      `Strictly NO text, NO words, NO letters, NO fake logos, NO watermarks inside the generated image.`,
    ].join("\n");
  }

  async function handleCopyGeminiImagePrompt() {
    const prompt = buildGeminiSeoImagePrompt();
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedGeminiPrompt(true);
      setTimeout(() => setCopiedGeminiPrompt(false), 3000);
    } catch {
      setError("Trình duyệt không cho phép copy tự động — vui lòng thử lại.");
    }
  }

  async function handleGenerateAiWebsiteThumbnail() {
    if (!detail || uploadingThumbnail) return;
    setUploadingThumbnail(true);
    setError(null);
    setSuccess(null);
    try {
      const latestVer = detail.versions[0];
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${detail.item.id}/upload-thumbnail`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: latestVer?.title ?? detail.item.title,
            hook: latestVer?.hook ?? "",
            body: latestVer?.body ?? "",
            cta: latestVer?.cta ?? "",
            visualPrompt: latestVer?.seoMeta?.visualBrief?.imagePrompt ?? "",
            applyLogo: applyWebsiteLogo,
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: {
          imageUrl: string;
          dataUri: string;
          sizeKb: number;
          logoApplied: boolean;
          imageNote?: string;
        };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        setError(json?.error?.message ?? "AI chưa thể tạo ảnh bìa lúc này.");
        return;
      }
      setUploadedThumbInfo({
        previewUrl: json.data.imageUrl,
        dataUri: json.data.dataUri,
        sizeKb: json.data.sizeKb,
        logoApplied: json.data.logoApplied,
      });
      setWebsiteThumbnailUrl("");
      setSuccess(
        `✨ ${json.data.imageNote ?? "AI đã tạo xong ảnh bìa WebP"} (${json.data.sizeKb} KB · 1200×675) — bấm Đăng/Cập nhật ngay!`,
      );
    } catch {
      setError("Lỗi kết nối khi gọi AI tạo ảnh bìa.");
    } finally {
      setUploadingThumbnail(false);
    }
  }

  async function handleUploadWebsiteThumbnail(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !detail || uploadingThumbnail) return;
    setUploadingThumbnail(true);
    setError(null);
    setSuccess(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("applyLogo", applyWebsiteLogo ? "true" : "false");
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${detail.item.id}/upload-thumbnail`,
        {
          method: "POST",
          body: formData,
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: {
          imageUrl: string;
          dataUri: string;
          sizeKb: number;
          logoApplied: boolean;
        };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        setError(json?.error?.message ?? "Không thể tải và nén ảnh bìa.");
        return;
      }
      setUploadedThumbInfo({
        previewUrl: json.data.imageUrl,
        dataUri: json.data.dataUri,
        sizeKb: json.data.sizeKb,
        logoApplied: json.data.logoApplied,
      });
      setWebsiteThumbnailUrl("");
      setSuccess(
        `✅ Đã tối ưu ảnh bìa chuẩn SEO WebP (${json.data.sizeKb} KB · 1200×675${json.data.logoApplied ? " · Đã gắn Logo Website" : ""}) — sẵn sàng xuất bản!`,
      );
    } catch {
      setError("Lỗi kết nối khi tải ảnh bìa lên.");
    } finally {
      setUploadingThumbnail(false);
    }
  }

  async function handlePublishWebsiteNow() {
    if (!detail || publishingWebsiteNow) return;
    setPublishingWebsiteNow(true);
    setError(null);
    setSuccess(null);
    try {
      const latestVer = detail.versions[0];
      const updateTarget = latestVer?.seoMeta?.cmsUpdateTarget;
      let integrationId = updateTarget?.integrationId ?? "";

      if (!integrationId) {
        const listRes = await fetch(
          `/api/v1/workspaces/${workspaceId}/integrations`,
          { cache: "no-store" },
        );
        const listJson = (await listRes.json().catch(() => null)) as {
          data?: {
            integrations?: Array<{
              id: string;
              platform: string;
              status: string;
            }>;
          };
        } | null;
        const cmsInt = listJson?.data?.integrations?.find(
          (i) => i.platform === "website_cms" && i.status === "active",
        );
        integrationId = cmsInt?.id ?? "";
      }

      if (!integrationId) {
        setError(
          "Chưa tìm thấy kết nối Website CMS đang hoạt động. Vui lòng kiểm tra mục Kênh & Xuất bản.",
        );
        return;
      }

      const trimmedThumb = websiteThumbnailUrl.trim();
      if (trimmedThumb && !/^https:\/\//i.test(trimmedThumb)) {
        setError("Link ảnh đại diện (Thumbnail) phải bắt đầu bằng https://");
        return;
      }
      const resolvedMediaUrl = uploadedThumbInfo?.dataUri || trimmedThumb || "";
      const cleanExtraFields: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(cmsExtraMediaFields)) {
        if (typeof v === "string" && v.trim()) {
          cleanExtraFields[k] = v.trim();
        } else if (Array.isArray(v) && v.length > 0) {
          cleanExtraFields[k] = v;
        }
      }

      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/publishing/jobs`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contentItemId: detail.item.id,
            integrationId,
            confirmLivePublish: true,
            ...(resolvedMediaUrl ? { mediaUrl: resolvedMediaUrl } : {}),
            ...(Object.keys(cleanExtraFields).length > 0
              ? { extraCmsFields: cleanExtraFields }
              : {}),
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: {
          job?: {
            status?: string;
            externalPostUrl?: string | null;
            errorMessage?: string | null;
            lastError?: string | null;
          };
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.job) {
        setError(
          json?.error?.message ?? "Không thể xuất bản/cập nhật lên Website.",
        );
        return;
      }
      if (json.data.job.status === "failed") {
        setError(
          json.data.job.lastError ??
            json.data.job.errorMessage ??
            "Website CMS từ chối xuất bản bài viết này.",
        );
        return;
      }
      const liveUrl = json.data.job.externalPostUrl;
      setSuccess(
        updateTarget
          ? `✅ Đã CẬP NHẬT thành công bản ghi trong '${updateTarget.collection}' lên Website!${liveUrl ? ` (${liveUrl})` : ""}`
          : `✅ Đã ĐĂNG MỚI thành công lên Website!${liveUrl ? ` (${liveUrl})` : ""}`,
      );
      await loadDetail(detail.item.id);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi đẩy bài viết sang Website CMS.");
    } finally {
      setPublishingWebsiteNow(false);
    }
  }

  async function handleDeleteContent(contentId: string) {
    if (deletingId) return;
    setDeletingId(contentId);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/contents/${contentId}`,
        { method: "DELETE" },
      );
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Không thể xóa bài viết.");
        return;
      }
      const remaining = contents.filter((c) => c.id !== contentId);
      setContents(remaining);
      if (selectedId === contentId) {
        setSelectedId(remaining[0]?.id ?? null);
        if (remaining.length === 0) setDetail(null);
      }
      setSuccess("🗑️ Đã xóa bài viết khỏi Content Studio.");
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi xóa bài viết.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCleanupRejectedContents() {
    const rejectedItems = contents.filter((c) => c.status === "rejected");
    if (rejectedItems.length === 0 || cleaningRejected) return;
    setCleaningRejected(true);
    setError(null);
    setSuccess(null);
    try {
      const deletedIds = new Set<string>();
      for (const item of rejectedItems) {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/contents/${item.id}`,
          { method: "DELETE" },
        );
        if (res.ok) deletedIds.add(item.id);
      }
      const remaining = contents.filter((c) => !deletedIds.has(c.id));
      setContents(remaining);
      if (selectedId && deletedIds.has(selectedId)) {
        setSelectedId(remaining[0]?.id ?? null);
        if (remaining.length === 0) setDetail(null);
      }
      setSuccess(`🗑️ Đã dọn sạch ${deletedIds.size} bài viết đã từ chối.`);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi dọn bài đã từ chối.");
    } finally {
      setCleaningRejected(false);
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
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Danh sách nội dung ({contents.length})
            </h2>
            {canWrite && contents.some((c) => c.status === "rejected") && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={cleaningRejected}
                onClick={() => void handleCleanupRejectedContents()}
                className="h-7 px-2 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                {cleaningRejected ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                Dọn bài đã từ chối (
                {contents.filter((c) => c.status === "rejected").length})
              </Button>
            )}
          </div>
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
                      {detail.versions[0]?.seoMeta?.cmsUpdateTarget && (
                        <Badge variant="warning">
                          {detail.versions[0].seoMeta.cmsUpdateTarget.action ===
                          "create"
                            ? `➕ Thêm vào Website (${detail.versions[0].seoMeta.cmsUpdateTarget.collection})`
                            : `✏️ Cập nhật Website (${detail.versions[0].seoMeta.cmsUpdateTarget.collection})`}
                        </Badge>
                      )}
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
                    {canWrite && detail.item.status === "published" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleDuplicateAsDraft()}
                        disabled={duplicating}
                      >
                        {duplicating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "📋"
                        )}
                        Nhân bản thành nháp
                      </Button>
                    )}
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
                    {canWrite && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={deletingId === detail.item.id}
                        onClick={() => void handleDeleteContent(detail.item.id)}
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        title="Xóa bài viết này"
                      >
                        {deletingId === detail.item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Xóa bài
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

                {activeTab === "preview" && (() => {
                  const lockedChannel =
                    detail.item.channel === "tiktok"
                      ? "tiktok"
                      : detail.item.channel === "website" ||
                          detail.item.channel === "landing_page"
                        ? "website"
                        : "facebook";
                  return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="secondary">
                        {lockedChannel === "facebook"
                          ? "📘 Xem trước chuẩn Facebook Feed"
                          : lockedChannel === "tiktok"
                            ? "🎬 Xem trước chuẩn Kịch bản Video TikTok / Reels"
                            : "🌐 Xem trước chuẩn Bài viết Website SEO"}
                      </Badge>
                      {lockedChannel === "tiktok" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => router.push("/video-studio")}
                        >
                          🎬 Mở Video Studio để dựng .MP4 9:16
                        </Button>
                      )}
                    </div>

                    {lockedChannel === "facebook" && (() => {
                      const activeVisualBrief = detail.versions[0]?.seoMeta?.visualBrief;
                      const generatedImageUrl = activeVisualBrief?.imageUrl;
                      const validBrandPhotos = brandPhotoUrls.filter(
                        (u) => !brokenBrandPhotoUrls[u],
                      );
                      const fallbackBrandPhoto =
                        validBrandPhotos.length > 0
                          ? validBrandPhotos[brandPhotoIndex % validBrandPhotos.length]
                          : null;

                      return (
                      <div className="mx-auto max-w-lg rounded-xl border border-border bg-background p-4 shadow-sm space-y-3">
                        <div className="flex items-center justify-between gap-2">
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
                          <div className="flex items-center gap-1.5">
                            {!generatedImageUrl && validBrandPhotos.length > 1 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setBrandPhotoIndex(
                                    (i) => (i + 1) % validBrandPhotos.length,
                                  )
                                }
                              >
                                🔄 Đổi ảnh ({(brandPhotoIndex % validBrandPhotos.length) + 1}/{validBrandPhotos.length})
                              </Button>
                            )}
                            {canWrite && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={generatingImage}
                                onClick={() => void handleGeneratePostImage(detail.item.id)}
                              >
                                {generatingImage
                                  ? "⏳ Đang tạo ảnh..."
                                  : generatedImageUrl
                                    ? "🔄 Tạo lại ảnh"
                                    : "🎨 Tạo ảnh bỏ vào bài"}
                              </Button>
                            )}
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
                        {generatedImageUrl ? (
                          <div className="overflow-hidden rounded-lg border border-border bg-muted">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={generatedImageUrl}
                              alt={editTitle || "Ảnh thiết kế bài đăng Facebook"}
                              className="w-full max-h-[520px] object-cover"
                            />
                            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10px] text-muted-foreground">
                              <span className="truncate" title={activeVisualBrief?.imageNote}>
                                🎨{" "}
                                {activeVisualBrief?.imageNote ||
                                  `Ảnh thiết kế bởi ${activeVisualBrief?.agentName ?? "AI Visual Designer"}`}
                              </span>
                              <a
                                href={`${generatedImageUrl}?download=1`}
                                className="shrink-0 font-medium text-primary hover:underline"
                              >
                                ⬇️ Tải ảnh WebP
                              </a>
                            </div>
                          </div>
                        ) : fallbackBrandPhoto ? (
                          <div className="overflow-hidden rounded-lg border border-border bg-muted">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={fallbackBrandPhoto}
                              alt={editTitle || "Ảnh thực tế doanh nghiệp"}
                              className="max-h-80 w-full object-cover"
                              onError={() =>
                                setBrokenBrandPhotoUrls((prev) => ({
                                  ...prev,
                                  [fallbackBrandPhoto]: true,
                                }))
                              }
                            />
                            <p className="px-2.5 py-1 text-[10px] text-muted-foreground">
                              📷 Ảnh thực tế lấy tự động từ Website / Facebook Page doanh nghiệp
                            </p>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-dashed border-border bg-muted/40 p-4 text-center text-xs text-muted-foreground">
                            Chưa có ảnh đính kèm — bấm <strong>&ldquo;🎨 Tạo ảnh bỏ vào bài&rdquo;</strong> ở góc trên để AI Visual Designer dựng ảnh WebP siêu nhẹ ngay.
                          </div>
                        )}
                      </div>
                      );
                    })()}

                    {detail.versions[0]?.seoMeta?.visualBrief && (() => {
                      const vb = detail.versions[0]!.seoMeta!.visualBrief!;
                      return (
                        <div className="mx-auto max-w-lg rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs space-y-2 dark:border-indigo-900/60 dark:bg-indigo-950/30">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-indigo-800 dark:text-indigo-200">
                              🎨 {vb.agentName} — Concept Hình ảnh & Prompt
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => {
                                const text = [
                                  vb.summary,
                                  ...vb.keyPoints,
                                  ...vb.recommendedActions.map((a) => a.action),
                                ]
                                  .filter(Boolean)
                                  .join("\n");
                                void navigator.clipboard?.writeText(text);
                              }}
                            >
                              📋 Copy Brief
                            </Button>
                          </div>
                          {vb.summary && (
                            <p className="text-foreground/90 leading-relaxed">
                              {vb.summary}
                            </p>
                          )}
                          {vb.keyPoints.length > 0 && (
                            <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                              {vb.keyPoints.slice(0, 5).map((pt, i) => (
                                <li key={i}>{pt}</li>
                              ))}
                            </ul>
                          )}
                          {vb.recommendedActions.length > 0 && (
                            <div className="space-y-1 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/60">
                              {vb.recommendedActions.slice(0, 3).map((act, i) => (
                                <p key={i} className="text-[11px] text-indigo-900 dark:text-indigo-200">
                                  • <strong>[{act.priority.toUpperCase()}]</strong> {act.action}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {lockedChannel === "tiktok" && (() => {
                      const latestMetaSlug = detail.versions[0]?.seoMeta?.slug ?? "";
                      const savedVideoId = latestMetaSlug.startsWith("video:")
                        ? latestMetaSlug.slice("video:".length)
                        : null;
                      const normItemTitle = (editTitle || detail.item.title)
                        .trim()
                        .toLowerCase();
                      const matchedStoredVideo = workspaceVideos.find((v) => {
                        const vt = v.title.trim().toLowerCase();
                        return (
                          vt === normItemTitle ||
                          vt.includes(normItemTitle.slice(0, 40)) ||
                          normItemTitle.includes(vt.slice(0, 40))
                        );
                      });
                      const activeVideo =
                        renderedVideos[detail.item.id] ??
                        (savedVideoId
                          ? {
                              id: savedVideoId,
                              videoUrl: `/api/v1/workspaces/${workspaceId}/videos/${savedVideoId}/file`,
                            }
                          : matchedStoredVideo ?? null);

                      return (
                        <div className="grid gap-4 md:grid-cols-2 items-start">
                          {/* Real 9:16 TikTok Video Player or 1-Click Render CTA */}
                          <div className="mx-auto w-full max-w-[300px] rounded-2xl border-2 border-zinc-800 bg-zinc-950 p-3 text-zinc-100 space-y-2.5">
                            {activeVideo ? (
                              <>
                                <div className="flex items-center justify-between gap-2">
                                  <Badge variant="success">🎬 Video .MP4 9:16 Sẵn sàng</Badge>
                                  {activeVideo.durationSec && (
                                    <span className="text-[11px] text-zinc-400">
                                      {activeVideo.durationSec}s
                                    </span>
                                  )}
                                </div>
                                <video
                                  key={activeVideo.videoUrl}
                                  src={activeVideo.videoUrl}
                                  controls
                                  playsInline
                                  className="aspect-[9/16] w-full rounded-xl bg-black object-cover"
                                />
                                <div className="flex gap-1.5">
                                  <a
                                    href={`${activeVideo.videoUrl}?download=1`}
                                    download
                                    className="flex-1 inline-flex items-center justify-center rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                                  >
                                    ⬇️ Tải .MP4 đăng TikTok
                                  </a>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void handleRenderVideoHere()}
                                    disabled={renderingVideo}
                                    className="border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800"
                                  >
                                    {renderingVideo ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      "Dựng lại"
                                    )}
                                  </Button>
                                </div>
                              </>
                            ) : (
                              <div className="flex aspect-[9/16] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/70 p-4 text-center">
                                <Badge variant="warning">Chưa dựng file Video .MP4</Badge>
                                <p className="text-xs leading-relaxed text-zinc-300">
                                  Đây hiện mới là <strong>kịch bản phân cảnh</strong>. Bấm nút bên dưới để AI tự tạo{" "}
                                  <strong>giọng đọc tiếng Việt + phụ đề CapCut + nhạc nền</strong> và xuất thành đoạn video{" "}
                                  <strong>.MP4 9:16</strong> xem trực tiếp ngay tại đây!
                                </p>
                                <Button
                                  size="sm"
                                  onClick={() => void handleRenderVideoHere()}
                                  disabled={renderingVideo}
                                  className="w-full bg-indigo-600 text-white hover:bg-indigo-500"
                                >
                                  {renderingVideo ? (
                                    <>
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      Đang dựng Video .MP4...
                                    </>
                                  ) : (
                                    "🎬 Tự dựng Video .MP4 ngay"
                                  )}
                                </Button>
                              </div>
                            )}
                          </div>

                          {/* Companion Script Reference */}
                          <div className="rounded-2xl border border-border bg-muted/30 p-4 space-y-2.5">
                            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                              Kịch bản phân cảnh &amp; Caption đăng TikTok
                            </p>
                            <p className="text-sm font-bold text-foreground">
                              ⚡ Hook 3s: {editHook || editTitle}
                            </p>
                            <div className="max-h-72 overflow-y-auto rounded-lg border border-border bg-background p-3 text-xs whitespace-pre-wrap leading-relaxed">
                              {editBody}
                            </div>
                            {editCta && (
                              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                👉 CTA: {editCta}
                              </p>
                            )}
                            {editHashtags && (
                              <p className="text-xs text-sky-600 dark:text-sky-400">
                                {editHashtags}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {lockedChannel === "website" && (() => {
                      const cmsTarget =
                        detail.versions[0]?.seoMeta?.cmsUpdateTarget;
                      const cmsCol = cmsTarget?.collection?.trim().toLowerCase() ?? "";
                      const isNonBlogTable = Boolean(
                        cmsCol && !["blog_posts", "posts", "news"].includes(cmsCol),
                      );
                      if (isNonBlogTable && cmsTarget) {
                        let previewRecord: Record<string, unknown> = {
                          ...(cmsTarget.proposedData ?? {}),
                        };
                        try {
                          const parsed = JSON.parse(editBody.trim()) as unknown;
                          if (
                            parsed &&
                            typeof parsed === "object" &&
                            !Array.isArray(parsed)
                          ) {
                            previewRecord = parsed as Record<string, unknown>;
                          }
                        } catch {
                          // fallback to proposedData
                        }
                        return (
                          <div className="rounded-xl border border-amber-300 bg-amber-50/30 dark:border-amber-800 dark:bg-amber-950/20 p-5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                                🗂️ Bản ghi chuẩn bị {cmsTarget.action === "create" ? "THÊM MỚI" : "CẬP NHẬT"} vào bảng{" "}
                                <code className="rounded bg-amber-500/20 px-1.5 py-0.5">{cmsCol}</code>
                              </h3>
                              <Badge variant="warning">
                                Không đăng vào blog_posts
                              </Badge>
                            </div>
                            <div className="divide-y divide-border rounded-lg border border-border bg-background text-xs">
                              {Object.entries(previewRecord).map(([k, v]) => (
                                <div
                                  key={k}
                                  className="grid grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-4"
                                >
                                  <span className="font-mono font-semibold text-muted-foreground">
                                    {k}
                                  </span>
                                  <span className="sm:col-span-3 whitespace-pre-wrap break-words">
                                    {typeof v === "object" && v !== null
                                      ? JSON.stringify(v, null, 2)
                                      : String(v ?? "")}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      }
                      return (
                        <article className="rounded-xl border border-border bg-background p-6 space-y-4">
                          {brandPhotoUrls.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="overflow-hidden rounded-lg border border-border bg-muted">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={brandPhotoUrls[brandPhotoIndex % brandPhotoUrls.length]}
                                  alt={editTitle || "Ảnh bìa bài SEO"}
                                  className="max-h-72 w-full object-cover"
                                />
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                <span>📷 Ảnh bìa thực tế từ Website / Page doanh nghiệp</span>
                                {brandPhotoUrls.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setBrandPhotoIndex(
                                        (i) => (i + 1) % brandPhotoUrls.length,
                                      )
                                    }
                                    className="font-medium text-primary hover:underline"
                                  >
                                    🔄 Đổi ảnh khác ({(brandPhotoIndex % brandPhotoUrls.length) + 1}/{brandPhotoUrls.length})
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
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
                      );
                    })()}
                  </div>
                  );
                })()}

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
                            {latestReview.finalDecision === "PASS" &&
                            latestReview.issues.every(
                              (iss) => iss.severity === "low",
                            ) ? (
                              <h4 className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                                💡 Gợi ý nhỏ tùy chọn ({latestReview.issues.length}) — Bài đã đạt chuẩn PASS ({latestReview.totalScore}/100đ), bạn KHÔNG cần bấm AI sửa lại mà có thể qua tab Phê duyệt đăng ngay!
                              </h4>
                            ) : (
                              <h4 className="text-xs font-semibold uppercase text-red-700 dark:text-red-400">
                                Vấn đề cần khắc phục ({latestReview.issues.length})
                              </h4>
                            )}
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
                            {canWrite && (
                              <Button
                                type="button"
                                variant="outline"
                                disabled={deletingId === detail.item.id}
                                onClick={() =>
                                  void handleDeleteContent(detail.item.id)
                                }
                                className="border-destructive/40 text-destructive hover:bg-destructive/10"
                              >
                                {deletingId === detail.item.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Trash2 className="h-4 w-4" />
                                )}
                                Xóa vĩnh viễn
                              </Button>
                            )}
                          </div>
                          {detail.item.status !== "pending_approval" &&
                            detail.item.status !== "approved" &&
                            detail.item.status !== "scheduled" &&
                            detail.item.status !== "published" && (
                              <p className="text-xs text-amber-700 dark:text-amber-300">
                                ℹ️ Nút <strong>Phê duyệt</strong> đang tạm khóa vì bài ở trạng thái{" "}
                                <strong>
                                  {(STATUS_META[detail.item.status] ?? { label: detail.item.status }).label}
                                </strong>{" "}
                                — hãy bấm <strong>Chạy Quality Gate</strong> (hoặc{" "}
                                <strong>AI Tự Chỉnh Sửa</strong>) để đạt <strong>PASS</strong> rồi phê duyệt.
                              </p>
                            )}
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
                        <div className="space-y-3">
                          {detail.item.channel === "website" && (
                            <div className="rounded-lg border border-indigo-300 bg-indigo-50/60 dark:border-indigo-800 dark:bg-indigo-950/30 p-4 space-y-2.5">
                              <div className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                                {detail.versions[0]?.seoMeta?.cmsUpdateTarget
                                  ?.action === "create"
                                  ? `➕ Thêm bản ghi mới vào bảng '${detail.versions[0].seoMeta.cmsUpdateTarget.collection}' trên Website`
                                  : detail.versions[0]?.seoMeta?.cmsUpdateTarget
                                    ? `🚀 Cập nhật trực tiếp bản ghi '${detail.versions[0].seoMeta.cmsUpdateTarget.collection}' lên Website`
                                    : "🚀 Đăng trực tiếp bài viết này lên Website ngay"}
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {detail.versions[0]?.seoMeta?.cmsUpdateTarget
                                  ?.action === "create"
                                  ? `Hệ thống sẽ gửi lệnh POST thêm bản ghi mới chuẩn cấu trúc vào bảng '${detail.versions[0].seoMeta.cmsUpdateTarget.collection}' trên Database Website.`
                                  : detail.versions[0]?.seoMeta?.cmsUpdateTarget
                                    ? "Hệ thống sẽ gửi lệnh PATCH cập nhật đúng bài viết hiện có trên Database Website và làm mới cache trang công khai."
                                    : "Hệ thống sẽ gửi lệnh POST đăng mới bài viết đã duyệt v" +
                                      detail.item.approvedVersion +
                                      " lên Database Website ngay lập tức."}
                              </p>
                              {detail.versions[0]?.seoMeta?.cmsUpdateTarget
                                ?.integrationId && (
                                <CmsMediaUploader
                                  workspaceId={workspaceId}
                                  contentId={detail.item.id}
                                  integrationId={
                                    detail.versions[0].seoMeta.cmsUpdateTarget
                                      .integrationId
                                  }
                                  collection={
                                    detail.versions[0].seoMeta.cmsUpdateTarget
                                      .collection
                                  }
                                  values={cmsExtraMediaFields}
                                  onChange={setCmsExtraMediaFields}
                                  onHasSchemaChange={setHasCmsMediaSchema}
                                />
                              )}
                              {!hasCmsMediaSchema && (
                              <div className="space-y-2 rounded-md border border-indigo-200/80 bg-background/80 p-3 dark:border-indigo-900">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <Label className="text-xs font-semibold">
                                    🖼️ Ảnh đại diện bài viết (chuẩn 16:9 WebP SEO + Logo Website)
                                  </Label>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void handleCopyGeminiImagePrompt()}
                                  >
                                    {copiedGeminiPrompt
                                      ? "✅ Đã copy Prompt Gemini!"
                                      : "📋 Copy Prompt tạo ảnh Gemini"}
                                  </Button>
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                  Quy trình nhanh: <strong>1.</strong> Bấm{" "}
                                  <em>Copy Prompt tạo ảnh Gemini</em> dán sang Gemini Web tải ảnh về máy →{" "}
                                  <strong>2.</strong> Chọn file ảnh từ máy bên dưới (tự nén nhẹ{" "}
                                  <code>.webp 1200×675</code> & gắn Logo Website) →{" "}
                                  <strong>3.</strong> Bấm Đăng/Cập nhật ngay.
                                </p>

                                <div className="flex flex-wrap items-center gap-2.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    disabled={uploadingThumbnail}
                                    onClick={() =>
                                      void handleGenerateAiWebsiteThumbnail()
                                    }
                                  >
                                    {uploadingThumbnail ? (
                                      <>
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        AI đang vẽ ảnh...
                                      </>
                                    ) : (
                                      "✨ AI Tự tạo ảnh ngay"
                                    )}
                                  </Button>
                                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
                                    {uploadingThumbnail ? (
                                      <>
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        Đang nén WebP...
                                      </>
                                    ) : (
                                      "📤 Tải ảnh từ máy tính lên"
                                    )}
                                    <input
                                      type="file"
                                      accept="image/png,image/jpeg,image/webp"
                                      disabled={uploadingThumbnail}
                                      onChange={(e) =>
                                        void handleUploadWebsiteThumbnail(e)
                                      }
                                      className="hidden"
                                    />
                                  </label>
                                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                                    <input
                                      type="checkbox"
                                      checked={applyWebsiteLogo}
                                      onChange={(e) =>
                                        setApplyWebsiteLogo(e.target.checked)
                                      }
                                      className="h-3.5 w-3.5 rounded border-input"
                                    />
                                    Tự gắn Logo Website lên góc ảnh
                                  </label>
                                </div>

                                {uploadedThumbInfo && (
                                  <div className="flex items-center gap-3 rounded-md border border-emerald-300/70 bg-emerald-50/50 p-2 dark:border-emerald-800 dark:bg-emerald-950/30">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={uploadedThumbInfo.dataUri}
                                      alt="Ảnh bìa WebP đã nén"
                                      className="h-14 w-24 rounded object-cover border border-border"
                                    />
                                    <div className="min-w-0 flex-1 text-xs">
                                      <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                                        ✅ Sẵn sàng xuất bản ({uploadedThumbInfo.sizeKb} KB · WebP 1200×675)
                                      </p>
                                      <p className="text-[11px] text-muted-foreground">
                                        {uploadedThumbInfo.logoApplied
                                          ? "Đã tự động gắn Logo thật từ Website vào góc trên bên trái."
                                          : "Ảnh WebP nhẹ chuẩn SEO (chưa gắn logo)."}
                                      </p>
                                    </div>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => setUploadedThumbInfo(null)}
                                    >
                                      Gỡ ảnh
                                    </Button>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <Input
                                    type="url"
                                    value={websiteThumbnailUrl}
                                    onChange={(e) => {
                                      setWebsiteThumbnailUrl(e.target.value);
                                      if (e.target.value.trim()) {
                                        setUploadedThumbInfo(null);
                                      }
                                    }}
                                    placeholder="Hoặc dán link ảnh HTTPS trực tiếp (https://...)"
                                    className="h-8 flex-1 min-w-[220px] text-xs"
                                  />
                                  {websiteThumbnailUrl && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => setWebsiteThumbnailUrl("")}
                                    >
                                      Xóa
                                    </Button>
                                  )}
                                </div>
                                {brandPhotoUrls.filter((u) =>
                                  /^https:\/\//i.test(u),
                                ).length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    <span className="text-[11px] text-muted-foreground">
                                      Chọn nhanh từ Kho ảnh:
                                    </span>
                                    {brandPhotoUrls
                                      .filter((u) => /^https:\/\//i.test(u))
                                      .slice(0, 5)
                                      .map((url, idx) => (
                                        <button
                                          key={url}
                                          type="button"
                                          onClick={() => {
                                            setWebsiteThumbnailUrl(url);
                                            setUploadedThumbInfo(null);
                                          }}
                                          className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                                            websiteThumbnailUrl === url
                                              ? "border-primary bg-primary text-primary-foreground"
                                              : "border-border bg-background hover:bg-muted"
                                          }`}
                                        >
                                          Ảnh #{idx + 1}
                                        </button>
                                      ))}
                                  </div>
                                )}
                              </div>
                              )}
                              <Button
                                type="button"
                                disabled={publishingWebsiteNow}
                                onClick={() => void handlePublishWebsiteNow()}
                              >
                                {publishingWebsiteNow ? (
                                  <>
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Đang đẩy lên Website...
                                  </>
                                ) : detail.versions[0]?.seoMeta?.cmsUpdateTarget
                                    ?.action === "create" ? (
                                  `➕ Thêm ngay vào '${detail.versions[0].seoMeta.cmsUpdateTarget.collection}' trên Website`
                                ) : detail.versions[0]?.seoMeta
                                    ?.cmsUpdateTarget ? (
                                  "✅ Cập nhật ngay lên Website"
                                ) : (
                                  "🚀 Đăng ngay lên Website"
                                )}
                              </Button>
                            </div>
                          )}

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
                                onChange={(e) =>
                                  setScheduleDatetime(e.target.value)
                                }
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
                        </div>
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
