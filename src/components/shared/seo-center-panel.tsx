"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Loader2,
  Plus,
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

export interface SeoKeywordRow {
  id: string;
  keyword: string;
  searchIntent: string;
  topicCluster: string;
  priority: string;
  targetUrl: string | null;
  status: string;
  notes: string;
  createdAt: string | Date;
}

export interface SeoBriefRow {
  id: string;
  primaryKeyword: string;
  searchIntent: string;
  secondaryKeywords: string[];
  topicCluster: string;
  metaTitle: string;
  metaDescription: string;
  slug: string;
  headingStructure: string[];
  internalLinkSuggestions: string[];
  technicalRecommendations: string[];
  createdAt: string | Date;
}

export interface SeoAiModelOption {
  value: string;
  label: string;
  provider: string;
  model: string;
}

interface SeoCenterPanelProps {
  workspaceId: string;
  timezone: string;
  canWrite: boolean;
  canRunAi: boolean;
  keywords: SeoKeywordRow[];
  briefs: SeoBriefRow[];
  aiModelOptions?: SeoAiModelOption[];
  defaultSeoAgentModel?: string;
}

export function SeoCenterPanel({
  workspaceId,
  timezone,
  canWrite,
  canRunAi,
  keywords: initialKeywords,
  briefs: initialBriefs,
  aiModelOptions = [],
  defaultSeoAgentModel = "gemini/gemini-2.5-flash",
}: SeoCenterPanelProps) {
  const router = useRouter();
  const [keywords, setKeywords] = React.useState(initialKeywords);
  const [briefs, setBriefs] = React.useState(initialBriefs);

  const [kw, setKw] = React.useState("");
  const [intent, setIntent] = React.useState("commercial");
  const [cluster, setCluster] = React.useState("");
  const [priority, setPriority] = React.useState("high");
  const [targetUrl, setTargetUrl] = React.useState("");
  const [addingKw, setAddingKw] = React.useState(false);

  const [seedKeyword, setSeedKeyword] = React.useState("");
  const [selectedKeywordId, setSelectedKeywordId] = React.useState<string | null>(
    null,
  );
  const [briefContext, setBriefContext] = React.useState("");
  const [generatingBrief, setGeneratingBrief] = React.useState(false);

  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const [auditingSeo, setAuditingSeo] = React.useState(false);
  const [selectedAuditModel, setSelectedAuditModel] = React.useState("auto");
  const [copiedCmdIdx, setCopiedCmdIdx] = React.useState<number | null>(null);
  const [savingGapIdx, setSavingGapIdx] = React.useState<number | null>(null);
  const [savedGapTopics, setSavedGapTopics] = React.useState<Record<string, boolean>>({});
  const [dispatchingGapIdx, setDispatchingGapIdx] = React.useState<number | null>(null);
  const [dispatchedGapTopics, setDispatchedGapTopics] = React.useState<Record<string, boolean>>({});
  const [showRawGscTable, setShowRawGscTable] = React.useState(false);

  type SeoAuditSnapshot = {
    generatedAt: string;
    brandName: string;
    websiteUrl: string;
    sources: {
      analysisMode?: "ai_live_search" | "ai_standard" | "fallback_deterministic";
      providerUsed?: string | null;
      modelUsed?: string | null;
      attemptedModels?: string[];
      agentUsed?: {
        id: string;
        slug: string;
        name: string;
        executionId: string | null;
      } | null;
      gscStatus: "gsc_live" | "workspace_seo_db" | "empty";
      gscQueriesCount: number;
      quickWinsCount: number;
      topPagesCount?: number;
      gscSummary?: {
        periodDays: number;
        totalClicks: number;
        totalImpressions: number;
        avgCtr: number;
        avgPosition: number;
        prevClicks: number | null;
        prevImpressions: number | null;
        clicksDeltaPct: number | null;
        impressionsDeltaPct: number | null;
        lowCtrOpportunities: Array<{
          query: string;
          impressions: number;
          clicks: number;
          ctr: number;
          position: number;
        }>;
      } | null;
      topQueriesSnapshot?: Array<{
        query: string;
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
      }>;
      topPagesSnapshot?: Array<{
        page: string;
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
      }>;
      sitemapCount: number;
      webTrendsCount: number;
      cmsCollections: string[];
      usedGoogleSearch: boolean;
      htmlAudit?: {
        url: string;
        title: string;
        titleLength: number;
        metaDescription: string;
        metaDescriptionLength: number;
        h1Count: number;
        firstH1: string;
        h2Count: number;
        hasCanonical: boolean;
        hasOgImage: boolean;
        jsonLdTypes: string[];
        imgTotal: number;
        imgMissingAlt: number;
      } | null;
      innerPageAudits?: Array<{
        url: string;
        title: string;
        titleLength: number;
        metaDescriptionLength: number;
        h1Count: number;
        hasCanonical: boolean;
        jsonLdTypes: string[];
        imgTotal: number;
        imgMissingAlt: number;
      }>;
      robotsTxt?: {
        reachable: boolean;
        hasSitemapDirective: boolean;
        blocksAll: boolean;
        disallowCount: number;
      } | null;
    };
    plan: {
      executiveSummary: string;
      seoHealthScore: number;
      quickWinOptimizations: Array<{
        query: string;
        currentPosition: string;
        impressions: number;
        issue: string;
        concreteFix: string;
        suggestedTitleOrMeta: string;
      }>;
      contentGapOpportunities: Array<{
        topic: string;
        targetCollection: string;
        searchIntent: string;
        whyItWins: string;
        readyDirectorCommand: string;
      }>;
      technicalAndStructureFixes: Array<{
        area: string;
        priority: "high" | "medium" | "low";
        issue: string;
        solution: string;
        expectedImpact: string;
      }>;
      roadmap30Days: Array<{
        week: string;
        focus: string;
        deliverables: string[];
      }>;
    };
  };

  const [auditResult, setAuditResult] = React.useState<SeoAuditSnapshot | null>(null);
  const [auditHistory, setAuditHistory] = React.useState<SeoAuditSnapshot[]>([]);

  React.useEffect(() => {
    try {
      const cached = window.localStorage.getItem(`seo_audit_plan_${workspaceId}`);
      if (cached) {
        setAuditResult(JSON.parse(cached) as SeoAuditSnapshot);
      } else {
        setAuditResult(null);
      }
      const cachedHistory = window.localStorage.getItem(
        `seo_audit_history_${workspaceId}`,
      );
      if (cachedHistory) {
        const parsedHist = JSON.parse(cachedHistory) as SeoAuditSnapshot[];
        if (Array.isArray(parsedHist)) {
          setAuditHistory(parsedHist.slice(0, 8));
        }
      } else {
        setAuditHistory([]);
      }
    } catch {
      setAuditResult(null);
      setAuditHistory([]);
    }
  }, [workspaceId]);

  async function handleRunSeoAuditPlan() {
    if (auditingSeo) return;
    setAuditingSeo(true);
    setError(null);
    setSuccess(null);
    try {
      const chosenOption =
        selectedAuditModel !== "auto"
          ? aiModelOptions.find((o) => o.value === selectedAuditModel)
          : undefined;
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/seo/audit-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            chosenOption
              ? {
                  provider: chosenOption.provider,
                  model: chosenOption.model,
                }
              : {},
          ),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: typeof auditResult;
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        setError(
          json?.error?.message ?? "Không thể tạo giải pháp tối ưu SEO lúc này.",
        );
        return;
      }
      setAuditResult(json.data);
      const nextHistory = [
        json.data,
        ...auditHistory.filter((h) => h.generatedAt !== json.data!.generatedAt),
      ].slice(0, 8);
      setAuditHistory(nextHistory);
      try {
        window.localStorage.setItem(
          `seo_audit_plan_${workspaceId}`,
          JSON.stringify(json.data),
        );
        window.localStorage.setItem(
          `seo_audit_history_${workspaceId}`,
          JSON.stringify(nextHistory),
        );
      } catch {
        // Non-fatal
      }
      setSuccess(
        json.data.sources.analysisMode === "fallback_deterministic"
          ? "AI hiện đang bận/hết lượt — hệ thống đã tự động lập Bộ Giải pháp SEO dự phòng từ dữ liệu GSC + Sitemap + HTML thật!"
          : "AI đã tự động nghiên cứu GSC 28 ngày + HTML thật + robots.txt + Internet và lập xong Bộ Giải pháp Tối ưu SEO cho Website!",
      );
    } catch {
      setError("Lỗi kết nối khi chạy AI nghiên cứu SEO.");
    } finally {
      setAuditingSeo(false);
    }
  }

  async function handleDispatchDirectorCommand(
    gap: {
      topic: string;
      targetCollection: string;
      readyDirectorCommand: string;
    },
    idx: number,
  ) {
    if (!canRunAi || dispatchingGapIdx !== null) return;
    setDispatchingGapIdx(idx);
    setError(null);
    setSuccess(null);
    try {
      const safeCollection = /^[a-z0-9_]+$/i.test(gap.targetCollection)
        ? gap.targetCollection
        : undefined;
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/command`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            command: gap.readyDirectorCommand.slice(0, 480),
            targetChannel: "website",
            targetCollection: safeCollection,
            executionMode: "ideas_only",
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: { status?: string; savedArtifacts?: unknown[] };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(
          json?.error?.message ??
            "Không thể giao lệnh cho Giám đốc lúc này (kiểm tra xem có AI nào đang hết lượt không).",
        );
        return;
      }
      setDispatchedGapTopics((prev) => ({ ...prev, [gap.topic]: true }));
      const createdCount = Array.isArray(json?.data?.savedArtifacts)
        ? json.data.savedArtifacts.length
        : 0;
      setSuccess(
        json?.data?.status === "paused_sleeping"
          ? `Đã giao lệnh "${gap.topic}" nhưng có AI đang hết lượt nên luồng tạm dừng — vào Văn phòng 3D để đổi model và tiếp tục.`
          : `Giám đốc đã xử lý xong lệnh "${gap.topic}" (bảng ${safeCollection ?? "website"})${createdCount > 0 ? ` và sinh ${createdCount} ý tưởng mới trong Trung tâm Ý tưởng!` : "!"}`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi gửi lệnh cho Giám đốc.");
    } finally {
      setDispatchingGapIdx(null);
    }
  }

  async function handleSaveGapAsKeyword(
    gap: {
      topic: string;
      targetCollection: string;
      searchIntent: string;
      whyItWins: string;
    },
    idx: number,
  ) {
    if (!canWrite || savingGapIdx !== null) return;
    setSavingGapIdx(idx);
    setError(null);
    setSuccess(null);
    try {
      const normalizedIntent = ["informational", "commercial", "transactional", "navigational"].includes(
        gap.searchIntent,
      )
        ? gap.searchIntent
        : "informational";
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/seo/keywords`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            keyword: gap.topic.slice(0, 120),
            searchIntent: normalizedIntent,
            topicCluster: gap.targetCollection || "website",
            priority: "high",
            targetUrl: null,
            notes: gap.whyItWins.slice(0, 280),
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { keyword: SeoKeywordRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể lưu từ khóa mục tiêu.");
        return;
      }
      setKeywords((prev) => [json.data!.keyword, ...prev]);
      setSavedGapTopics((prev) => ({ ...prev, [gap.topic]: true }));
      setSuccess(`Đã lưu "${gap.topic}" vào danh sách Từ khóa mục tiêu!`);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi lưu từ khóa mục tiêu.");
    } finally {
      setSavingGapIdx(null);
    }
  }

  React.useEffect(() => {
    setKeywords(initialKeywords);
    setBriefs(initialBriefs);
  }, [initialKeywords, initialBriefs]);

  async function handleAddKeyword(e: React.FormEvent) {
    e.preventDefault();
    setAddingKw(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/seo/keywords`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            keyword: kw,
            searchIntent: intent,
            topicCluster: cluster,
            priority,
            targetUrl: targetUrl.trim() || null,
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { keyword: SeoKeywordRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể thêm từ khóa SEO.");
        return;
      }
      setKeywords((prev) => [json.data!.keyword, ...prev]);
      setKw("");
      setCluster("");
      setTargetUrl("");
      setSuccess("Đã thêm từ khóa SEO vào danh sách.");
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi thêm từ khóa.");
    } finally {
      setAddingKw(false);
    }
  }

  async function handleDeleteKeyword(id: string) {
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/seo/keywords/${id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        setError("Không thể xóa từ khóa.");
        return;
      }
      setKeywords((prev) => prev.filter((k) => k.id !== id));
    } catch {
      setError("Lỗi kết nối khi xóa từ khóa.");
    }
  }

  async function handleGenerateBrief(e: React.FormEvent) {
    e.preventDefault();
    setGeneratingBrief(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/seo/briefs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seedKeyword,
          keywordId: selectedKeywordId,
          context: briefContext.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        data?: { brief: SeoBriefRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể tạo SEO Brief.");
        return;
      }
      setBriefs((prev) => [json.data!.brief, ...prev]);
      setSeedKeyword("");
      setSelectedKeywordId(null);
      setBriefContext("");
      setSuccess("AI SEO Specialist đã lập xong SEO Content Brief!");
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi gọi AI SEO Specialist.");
    } finally {
      setGeneratingBrief(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Globe className="h-6 w-6 text-primary" />
            Trung tâm SEO (SEO Center)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý từ khóa theo Search Intent & Topic Cluster, tạo{" "}
            <strong>SEO Content Brief</strong> hoàn chỉnh bằng AI SEO Specialist
            và kiểm tra chuẩn On-page (Meta Title / Meta Description / Slug /
            Headings).
          </p>
        </div>
        <div className="flex gap-2">
          <Badge variant="outline">{keywords.length} từ khóa</Badge>
          <Badge variant="outline">{briefs.length} SEO Brief</Badge>
        </div>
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

      {canRunAi && (
        <Card className="border-sky-200/80 bg-sky-50/30 dark:border-sky-900 dark:bg-sky-950/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              AI Nghiên cứu GSC + Internet → Giải pháp Tối ưu SEO Toàn diện
            </CardTitle>
            <CardDescription>
              Đọc trực tiếp Google Search Console (28 ngày) + Sitemap + cấu trúc
              Database Website + tra cứu xu hướng Google Search để chỉ ra chính
              xác các trang Quick-Win cần sửa, lỗ hổng nội dung, lỗi kỹ thuật
              SEO và lộ trình 30 ngày.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground max-w-xl">
                Không cần nhập gì — bấm 1 chạm để AI tự đọc toàn bộ dữ liệu GSC
                28 ngày, HTML thật, Sitemap, cấu trúc bảng Website và đối chiếu
                Internet. Nếu model đang chọn hết lượt, hệ thống tự động đổi sang
                model/API Key còn lượt.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Chọn AI Model nghiên cứu SEO"
                  value={selectedAuditModel}
                  onChange={(e) => setSelectedAuditModel(e.target.value)}
                  disabled={auditingSeo}
                  className="h-9 rounded-md border bg-background px-2.5 text-xs max-w-[280px]"
                >
                  <option value="auto">
                    🤖 Tự động ({defaultSeoAgentModel} · tự đổi khi hết lượt)
                  </option>
                  {aiModelOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  disabled={auditingSeo}
                  onClick={() => void handleRunSeoAuditPlan()}
                >
                  {auditingSeo ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      AI đang tự nghiên cứu GSC &amp; Internet...
                    </>
                  ) : auditResult ? (
                    <>
                      <Globe className="h-4 w-4" />
                      Cập nhật lại nghiên cứu SEO mới nhất
                    </>
                  ) : (
                    <>
                      <Globe className="h-4 w-4" />
                      🚀 AI Tự nghiên cứu GSC + Internet &amp; Ra giải pháp SEO
                    </>
                  )}
                </Button>
              </div>
            </div>

            {auditResult && (
              <div className="space-y-4 pt-2">
                {/* Summary & Data Sources Bar */}
                <div className="rounded-lg border bg-background p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Badge variant="default">
                        Điểm SEO ước tính: {auditResult.plan.seoHealthScore}/100
                      </Badge>
                      {auditResult.sources.agentUsed && (
                        <Badge variant="outline">
                          🤖 {auditResult.sources.agentUsed.name}
                          {auditResult.sources.agentUsed.executionId
                            ? " · Đã ghi X-Ray"
                            : ""}
                        </Badge>
                      )}
                      {auditResult.sources.analysisMode === "ai_live_search" ||
                      (!auditResult.sources.analysisMode &&
                        auditResult.sources.usedGoogleSearch) ? (
                        <Badge variant="success">
                          ✨ AI + Google Search Live
                          {auditResult.sources.modelUsed
                            ? ` · ${auditResult.sources.modelUsed}`
                            : ""}
                        </Badge>
                      ) : auditResult.sources.analysisMode === "ai_standard" ? (
                        <Badge variant="secondary">
                          🤖 AI Phân tích
                          {auditResult.sources.modelUsed
                            ? ` · ${auditResult.sources.providerUsed ? `${auditResult.sources.providerUsed}/` : ""}${auditResult.sources.modelUsed}`
                            : ""}
                        </Badge>
                      ) : (
                        <Badge variant="warning">
                          ⚠️ Chế độ dự phòng (AI bận)
                        </Badge>
                      )}
                      {Array.isArray(auditResult.sources.attemptedModels) &&
                        auditResult.sources.attemptedModels.length > 1 &&
                        auditResult.sources.modelUsed && (
                          <Badge variant="outline">
                            🔄 Tự đổi model ({auditResult.sources.attemptedModels.length}{" "}
                            lần thử)
                          </Badge>
                        )}
                      <Badge variant="secondary">
                        GSC: {auditResult.sources.gscQueriesCount} từ khóa
                        {typeof auditResult.sources.topPagesCount === "number" &&
                        auditResult.sources.topPagesCount > 0
                          ? ` · ${auditResult.sources.topPagesCount} trang đích`
                          : ""}{" "}
                        ({auditResult.sources.quickWinsCount} Quick-Win)
                      </Badge>
                      <Badge variant="outline">
                        Sitemap: {auditResult.sources.sitemapCount} URL
                      </Badge>
                      {auditResult.sources.htmlAudit && (
                        <Badge variant="outline">
                          🔍 Soi HTML thật: Title{" "}
                          {auditResult.sources.htmlAudit.titleLength}kt · H1:
                          {auditResult.sources.htmlAudit.h1Count} · Schema:
                          {auditResult.sources.htmlAudit.jsonLdTypes.length} · Ảnh
                          thiếu alt:
                          {auditResult.sources.htmlAudit.imgMissingAlt}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed">
                    {auditResult.plan.executiveSummary}
                  </p>

                  {/* Audit History Strip (so sánh tiến bộ qua các lần quét) */}
                  {auditHistory.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t text-[11px]">
                      <span className="text-muted-foreground font-medium">
                        🕒 Lịch sử quét ({auditHistory.length}):
                      </span>
                      {auditHistory.map((snap, hIdx) => {
                        const isActive =
                          snap.generatedAt === auditResult.generatedAt;
                        const prevSnap = auditHistory[hIdx + 1];
                        const scoreDelta = prevSnap
                          ? snap.plan.seoHealthScore -
                            prevSnap.plan.seoHealthScore
                          : null;
                        return (
                          <button
                            key={snap.generatedAt}
                            type="button"
                            onClick={() => setAuditResult(snap)}
                            className={`rounded-md border px-2 py-0.5 transition-colors ${
                              isActive
                                ? "border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200 font-medium"
                                : "hover:bg-muted text-muted-foreground"
                            }`}
                          >
                            {formatDateTime(snap.generatedAt, timezone)} ·{" "}
                            <strong>{snap.plan.seoHealthScore}đ</strong>
                            {scoreDelta !== null && scoreDelta !== 0 && (
                              <span
                                className={
                                  scoreDelta > 0
                                    ? " text-emerald-600 dark:text-emerald-400"
                                    : " text-rose-600 dark:text-rose-400"
                                }
                              >
                                {" "}
                                ({scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* GSC 28-Day KPI Summary Cards */}
                {auditResult.sources.gscSummary && (
                  <div className="grid gap-2.5 grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-lg border bg-background p-3">
                      <div className="text-[11px] text-muted-foreground">
                        Tổng Clicks ({auditResult.sources.gscSummary.periodDays} ngày)
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-lg font-bold">
                          {auditResult.sources.gscSummary.totalClicks.toLocaleString("vi-VN")}
                        </span>
                        {auditResult.sources.gscSummary.clicksDeltaPct !== null && (
                          <span
                            className={`text-xs font-medium ${
                              auditResult.sources.gscSummary.clicksDeltaPct >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {auditResult.sources.gscSummary.clicksDeltaPct >= 0
                              ? `+${auditResult.sources.gscSummary.clicksDeltaPct}%`
                              : `${auditResult.sources.gscSummary.clicksDeltaPct}%`}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="rounded-lg border bg-background p-3">
                      <div className="text-[11px] text-muted-foreground">
                        Tổng Hiển thị (Impressions)
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-lg font-bold">
                          {auditResult.sources.gscSummary.totalImpressions.toLocaleString("vi-VN")}
                        </span>
                        {auditResult.sources.gscSummary.impressionsDeltaPct !==
                          null && (
                          <span
                            className={`text-xs font-medium ${
                              auditResult.sources.gscSummary.impressionsDeltaPct >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {auditResult.sources.gscSummary.impressionsDeltaPct >= 0
                              ? `+${auditResult.sources.gscSummary.impressionsDeltaPct}%`
                              : `${auditResult.sources.gscSummary.impressionsDeltaPct}%`}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="rounded-lg border bg-background p-3">
                      <div className="text-[11px] text-muted-foreground">
                        CTR trung bình
                      </div>
                      <div className="mt-1 text-lg font-bold">
                        {auditResult.sources.gscSummary.avgCtr}%
                      </div>
                    </div>
                    <div className="rounded-lg border bg-background p-3">
                      <div className="text-[11px] text-muted-foreground">
                        Vị trí trung bình
                      </div>
                      <div className="mt-1 text-lg font-bold">
                        #{auditResult.sources.gscSummary.avgPosition}
                      </div>
                    </div>
                  </div>
                )}

                {/* Technical Health Checklist (Trang chủ + robots.txt + Trang con GSC) */}
                {(auditResult.sources.htmlAudit || auditResult.sources.robotsTxt) && (
                  <div className="rounded-lg border bg-background p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        🩺 Sức khỏe Kỹ thuật SEO (Quét trực tiếp)
                      </span>
                      {Array.isArray(auditResult.sources.innerPageAudits) &&
                        auditResult.sources.innerPageAudits.length > 0 && (
                          <span className="text-[11px] text-muted-foreground">
                            Đã soi Trang chủ +{" "}
                            {auditResult.sources.innerPageAudits.length} trang con
                            Top GSC
                          </span>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {auditResult.sources.htmlAudit && (
                        <>
                          <Badge
                            variant={
                              auditResult.sources.htmlAudit.titleLength >= 30 &&
                              auditResult.sources.htmlAudit.titleLength <= 65
                                ? "success"
                                : "warning"
                            }
                          >
                            Title: {auditResult.sources.htmlAudit.titleLength}kt
                          </Badge>
                          <Badge
                            variant={
                              auditResult.sources.htmlAudit.metaDescriptionLength >=
                                110 &&
                              auditResult.sources.htmlAudit.metaDescriptionLength <=
                                165
                                ? "success"
                                : "warning"
                            }
                          >
                            Meta Desc:{" "}
                            {auditResult.sources.htmlAudit.metaDescriptionLength}kt
                          </Badge>
                          <Badge
                            variant={
                              auditResult.sources.htmlAudit.h1Count === 1
                                ? "success"
                                : "destructive"
                            }
                          >
                            H1: {auditResult.sources.htmlAudit.h1Count} thẻ
                          </Badge>
                          <Badge
                            variant={
                              auditResult.sources.htmlAudit.hasCanonical
                                ? "success"
                                : "destructive"
                            }
                          >
                            Canonical:{" "}
                            {auditResult.sources.htmlAudit.hasCanonical
                              ? "Có"
                              : "Thiếu"}
                          </Badge>
                          <Badge
                            variant={
                              auditResult.sources.htmlAudit.hasOgImage
                                ? "success"
                                : "warning"
                            }
                          >
                            OG Image:{" "}
                            {auditResult.sources.htmlAudit.hasOgImage
                              ? "Có"
                              : "Thiếu"}
                          </Badge>
                          <Badge
                            variant={
                              auditResult.sources.htmlAudit.jsonLdTypes.length > 0
                                ? "success"
                                : "warning"
                            }
                          >
                            Schema:{" "}
                            {auditResult.sources.htmlAudit.jsonLdTypes.length > 0
                              ? auditResult.sources.htmlAudit.jsonLdTypes.join(", ")
                              : "Chưa có"}
                          </Badge>
                          <Badge
                            variant={
                              auditResult.sources.htmlAudit.imgMissingAlt === 0
                                ? "success"
                                : "warning"
                            }
                          >
                            Ảnh thiếu Alt:{" "}
                            {auditResult.sources.htmlAudit.imgMissingAlt}/
                            {auditResult.sources.htmlAudit.imgTotal}
                          </Badge>
                        </>
                      )}
                      {auditResult.sources.robotsTxt && (
                        <Badge
                          variant={
                            auditResult.sources.robotsTxt.blocksAll
                              ? "destructive"
                              : auditResult.sources.robotsTxt.reachable &&
                                  auditResult.sources.robotsTxt.hasSitemapDirective
                                ? "success"
                                : "warning"
                          }
                        >
                          robots.txt:{" "}
                          {!auditResult.sources.robotsTxt.reachable
                            ? "Không thấy"
                            : auditResult.sources.robotsTxt.blocksAll
                              ? "ĐANG CHẶN GOOGLEBOT!"
                              : auditResult.sources.robotsTxt.hasSitemapDirective
                                ? "OK (có Sitemap)"
                                : "Thiếu dòng Sitemap"}
                        </Badge>
                      )}
                    </div>
                  </div>
                )}

                {/* Low-CTR Alert & Collapsible Raw GSC Data Table */}
                {((auditResult.sources.gscSummary?.lowCtrOpportunities?.length ?? 0) >
                  0 ||
                  (auditResult.sources.topQueriesSnapshot?.length ?? 0) > 0) && (
                  <div className="rounded-lg border bg-background p-3 space-y-2 text-xs">
                    {(auditResult.sources.gscSummary?.lowCtrOpportunities?.length ??
                      0) > 0 && (
                      <div className="rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-2.5 py-2 space-y-1">
                        <div className="font-semibold text-amber-800 dark:text-amber-300">
                          ⚠️ Cảnh báo Đốt hiển thị (Hiển thị cao nhưng CTR &lt; 1.5% — nên sửa Meta Title ngay):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {auditResult.sources.gscSummary!.lowCtrOpportunities.map(
                            (item) => (
                              <Badge key={item.query} variant="warning">
                                &ldquo;{item.query}&rdquo; ({item.impressions} imp ·
                                CTR {item.ctr}% · #{item.position})
                              </Badge>
                            ),
                          )}
                        </div>
                      </div>
                    )}

                    {(auditResult.sources.topQueriesSnapshot?.length ?? 0) > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowRawGscTable((v) => !v)}
                          className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline"
                        >
                          {showRawGscTable
                            ? "▾ Ẩn bảng số liệu GSC thật"
                            : `▸ Xem bảng số liệu GSC thật (${auditResult.sources.topQueriesSnapshot?.length ?? 0} từ khóa · ${auditResult.sources.topPagesSnapshot?.length ?? 0} trang đích)`}
                        </button>
                        {showRawGscTable && (
                          <div className="mt-2 grid gap-3 lg:grid-cols-2">
                            <div className="overflow-x-auto rounded border">
                              <table className="w-full text-left text-[11px]">
                                <thead className="bg-muted/60">
                                  <tr>
                                    <th className="px-2 py-1.5">Top Từ khóa GSC</th>
                                    <th className="px-2 py-1.5 text-right">Click</th>
                                    <th className="px-2 py-1.5 text-right">Imp</th>
                                    <th className="px-2 py-1.5 text-right">CTR</th>
                                    <th className="px-2 py-1.5 text-right">Top</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y">
                                  {(auditResult.sources.topQueriesSnapshot ?? []).map(
                                    (q) => (
                                      <tr key={q.query}>
                                        <td className="px-2 py-1 font-medium">
                                          {q.query}
                                        </td>
                                        <td className="px-2 py-1 text-right">
                                          {q.clicks}
                                        </td>
                                        <td className="px-2 py-1 text-right">
                                          {q.impressions}
                                        </td>
                                        <td className="px-2 py-1 text-right">
                                          {q.ctr}%
                                        </td>
                                        <td className="px-2 py-1 text-right">
                                          {q.position}
                                        </td>
                                      </tr>
                                    ),
                                  )}
                                </tbody>
                              </table>
                            </div>
                            {(auditResult.sources.topPagesSnapshot?.length ?? 0) >
                              0 && (
                              <div className="overflow-x-auto rounded border">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="bg-muted/60">
                                    <tr>
                                      <th className="px-2 py-1.5">Top Trang đích</th>
                                      <th className="px-2 py-1.5 text-right">Click</th>
                                      <th className="px-2 py-1.5 text-right">Imp</th>
                                      <th className="px-2 py-1.5 text-right">CTR</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y">
                                    {(auditResult.sources.topPagesSnapshot ?? []).map(
                                      (p) => (
                                        <tr key={p.page}>
                                          <td
                                            className="px-2 py-1 max-w-[220px] truncate"
                                            title={p.page}
                                          >
                                            {p.page.replace(/^https?:\/\/[^/]+/, "") ||
                                              "/"}
                                          </td>
                                          <td className="px-2 py-1 text-right">
                                            {p.clicks}
                                          </td>
                                          <td className="px-2 py-1 text-right">
                                            {p.impressions}
                                          </td>
                                          <td className="px-2 py-1 text-right">
                                            {p.ctr}%
                                          </td>
                                        </tr>
                                      ),
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 1. Quick-Win Optimizations */}
                {auditResult.plan.quickWinOptimizations.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">
                      1. 🚀 Quick-Win: Tối ưu từ khóa/trang cũ đang Top 4–15 lên Top 1–3
                    </h3>
                    <div className="grid gap-2.5 md:grid-cols-2">
                      {auditResult.plan.quickWinOptimizations.map((qw, idx) => (
                        <div
                          key={`${qw.query}-${idx}`}
                          className="rounded-lg border bg-background p-3 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm">
                              {qw.query}
                            </span>
                            <Badge variant="warning">{qw.currentPosition}</Badge>
                          </div>
                          <p className="text-muted-foreground">
                            <strong>Vấn đề:</strong> {qw.issue}
                          </p>
                          <p>
                            <strong>Giải pháp sửa:</strong> {qw.concreteFix}
                          </p>
                          {qw.suggestedTitleOrMeta && (
                            <p className="rounded bg-muted/60 px-2 py-1 text-[11px]">
                              <strong>Gợi ý Title/Meta:</strong>{" "}
                              {qw.suggestedTitleOrMeta}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. Content Gap Opportunities */}
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    2. 💡 Lỗ hổng nội dung mới (GSC + Xu hướng Internet)
                  </h3>
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {auditResult.plan.contentGapOpportunities.map((gap, idx) => (
                      <div
                        key={`${gap.topic}-${idx}`}
                        className="rounded-lg border bg-background p-3 text-xs space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-semibold text-sm">
                            {gap.topic}
                          </span>
                          <div className="flex items-center gap-1">
                            <Badge variant="secondary">
                              🗂️ {gap.targetCollection}
                            </Badge>
                            <Badge variant="outline">{gap.searchIntent}</Badge>
                          </div>
                        </div>
                        <p className="text-muted-foreground">{gap.whyItWins}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {canRunAi && (
                            <Button
                              type="button"
                              size="sm"
                              variant="default"
                              className="h-7 text-[11px]"
                              disabled={
                                dispatchingGapIdx !== null ||
                                Boolean(dispatchedGapTopics[gap.topic])
                              }
                              onClick={() =>
                                void handleDispatchDirectorCommand(gap, idx)
                              }
                            >
                              {dispatchingGapIdx === idx ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Đang giao Giám đốc...
                                </>
                              ) : dispatchedGapTopics[gap.topic] ? (
                                "✅ Đã giao Giám đốc!"
                              ) : (
                                "🚀 Giao Giám đốc chạy ngay"
                              )}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={() => {
                              void navigator.clipboard.writeText(
                                gap.readyDirectorCommand,
                              );
                              setCopiedCmdIdx(idx);
                              setTimeout(() => setCopiedCmdIdx(null), 2000);
                            }}
                          >
                            {copiedCmdIdx === idx
                              ? "✅ Đã copy lệnh Giám đốc!"
                              : "📋 Copy lệnh"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 text-[11px]"
                            onClick={() => {
                              setSeedKeyword(gap.topic);
                              setBriefContext(gap.whyItWins);
                            }}
                          >
                            ↳ Đưa xuống lập SEO Brief
                          </Button>
                          {canWrite && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 text-[11px]"
                              disabled={
                                savingGapIdx !== null ||
                                Boolean(savedGapTopics[gap.topic])
                              }
                              onClick={() => void handleSaveGapAsKeyword(gap, idx)}
                            >
                              {savingGapIdx === idx ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Đang lưu...
                                </>
                              ) : savedGapTopics[gap.topic] ? (
                                "✅ Đã lưu Từ khóa"
                              ) : (
                                "+ Lưu Từ khóa"
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Technical, Internal Link & Schema Fixes */}
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    3. 🛠️ Giải pháp Kỹ thuật SEO, Schema Markup &amp; Liên kết nội bộ
                  </h3>
                  <div className="space-y-2">
                    {auditResult.plan.technicalAndStructureFixes.map(
                      (fix, idx) => (
                        <div
                          key={`${fix.area}-${idx}`}
                          className="rounded-lg border bg-background p-3 text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={
                                fix.priority === "high"
                                  ? "destructive"
                                  : fix.priority === "medium"
                                    ? "warning"
                                    : "outline"
                              }
                            >
                              {fix.priority.toUpperCase()}
                            </Badge>
                            <Badge variant="secondary">{fix.area}</Badge>
                            <span className="font-semibold">{fix.issue}</span>
                          </div>
                          <p>
                            <strong>Cách tối ưu:</strong> {fix.solution}
                          </p>
                          <p className="text-emerald-700 dark:text-emerald-400">
                            <strong>Tác động kỳ vọng:</strong>{" "}
                            {fix.expectedImpact}
                          </p>
                        </div>
                      ),
                    )}
                  </div>
                </div>

                {/* 4. 30-Day Roadmap */}
                {auditResult.plan.roadmap30Days.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">
                      4. 📅 Lộ trình thực thi SEO 30 ngày
                    </h3>
                    <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-4">
                      {auditResult.plan.roadmap30Days.map((wk, idx) => (
                        <div
                          key={`${wk.week}-${idx}`}
                          className="rounded-lg border bg-background p-3 text-xs space-y-1.5"
                        >
                          <div className="font-semibold text-sky-700 dark:text-sky-300">
                            {wk.week}: {wk.focus}
                          </div>
                          <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                            {wk.deliverables.map((d, di) => (
                              <li key={di}>{d}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* AI SEO Brief Generator */}
        {canRunAi && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Lập SEO Content Brief bằng AI
              </CardTitle>
              <CardDescription>
                Sinh từ khóa phụ, Meta Title (50–60 ký tự), Meta Description
                (140–160 ký tự), Slug, cấu trúc H1–H3 và gợi ý Internal Links.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleGenerateBrief} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="seo-seed">Từ khóa chính *</Label>
                  <Input
                    id="seo-seed"
                    value={seedKeyword}
                    onChange={(e) => {
                      setSeedKeyword(e.target.value);
                      setSelectedKeywordId(null);
                    }}
                    placeholder="VD: phần mềm ai marketing cho doanh nghiệp vừa và nhỏ"
                    required
                    minLength={2}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="seo-ctx">Ghi chú mục tiêu bài viết</Label>
                  <Input
                    id="seo-ctx"
                    value={briefContext}
                    onChange={(e) => setBriefContext(e.target.value)}
                    placeholder="VD: Bài so sánh giải pháp để kéo traffic đăng ký dùng thử"
                  />
                </div>
                <Button type="submit" disabled={generatingBrief}>
                  {generatingBrief ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  Tạo SEO Brief bằng AI
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Keyword Manager */}
        {canWrite && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Thêm từ khóa mục tiêu</CardTitle>
              <CardDescription>
                Phân loại theo ý định tìm kiếm (Search Intent) và cụm chủ đề
                (Topic Cluster).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddKeyword} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    value={kw}
                    onChange={(e) => setKw(e.target.value)}
                    placeholder="Từ khóa SEO *"
                    required
                  />
                  <Input
                    value={cluster}
                    onChange={(e) => setCluster(e.target.value)}
                    placeholder="Topic Cluster (VD: AI Automation)"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <select
                    suppressHydrationWarning
                    value={intent}
                    onChange={(e) => setIntent(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="informational">Informational</option>
                    <option value="commercial">Commercial</option>
                    <option value="transactional">Transactional</option>
                    <option value="navigational">Navigational</option>
                  </select>
                  <select
                    suppressHydrationWarning
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="high">Ưu tiên cao</option>
                    <option value="medium">Trung bình</option>
                    <option value="low">Thấp</option>
                  </select>
                  <Input
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    placeholder="/blog/... hoặc https://..."
                  />
                </div>
                <Button type="submit" variant="outline" disabled={addingKw}>
                  {addingKw ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  Lưu từ khóa
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Keywords List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Danh sách từ khóa SEO</CardTitle>
        </CardHeader>
        <CardContent>
          {keywords.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Chưa có từ khóa nào.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Từ khóa</th>
                    <th className="py-2 pr-3">Intent</th>
                    <th className="py-2 pr-3">Topic Cluster</th>
                    <th className="py-2 pr-3">Ưu tiên</th>
                    <th className="py-2 pr-3">Target URL</th>
                    <th className="py-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {keywords.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-3 font-medium">{item.keyword}</td>
                      <td className="py-2.5 pr-3">
                        <Badge variant="outline">{item.searchIntent}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-muted-foreground">
                        {item.topicCluster || "—"}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          variant={
                            item.priority === "high"
                              ? "destructive"
                              : item.priority === "medium"
                                ? "warning"
                                : "secondary"
                          }
                        >
                          {item.priority}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                        {item.targetUrl || "—"}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {canRunAi && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setSeedKeyword(item.keyword);
                                setSelectedKeywordId(item.id);
                              }}
                            >
                              Lập Brief
                            </Button>
                          )}
                          {canWrite && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="Xóa từ khóa"
                              onClick={() => handleDeleteKeyword(item.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* SEO Briefs */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          SEO Content Briefs ({briefs.length})
        </h2>
        {briefs.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Chưa có SEO Brief nào. Hãy nhập từ khóa gốc ở trên để AI SEO
              Specialist tạo Brief chi tiết.
            </CardContent>
          </Card>
        ) : (
          briefs.map((brief) => {
            const titleLen = brief.metaTitle.length;
            const descLen = brief.metaDescription.length;
            return (
              <Card key={brief.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">
                        {brief.primaryKeyword}
                      </CardTitle>
                      <CardDescription>
                        Intent: {brief.searchIntent}
                        {brief.topicCluster ? ` • Cluster: ${brief.topicCluster}` : ""}
                        {" • "}Slug: <code>/{brief.slug}</code> •{" "}
                        {formatDateTime(brief.createdAt, timezone)}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge
                        variant={
                          titleLen >= 40 && titleLen <= 65 ? "success" : "warning"
                        }
                      >
                        Title: {titleLen} ký tự
                      </Badge>
                      <Badge
                        variant={
                          descLen >= 120 && descLen <= 165 ? "success" : "warning"
                        }
                      >
                        Desc: {descLen} ký tự
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
                    <p className="font-semibold text-blue-700 dark:text-blue-400">
                      {brief.metaTitle}
                    </p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      https://example.com/{brief.slug}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {brief.metaDescription}
                    </p>
                  </div>

                  {brief.secondaryKeywords.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        Từ khóa phụ:
                      </span>
                      {brief.secondaryKeywords.map((sk, idx) => (
                        <Badge key={idx} variant="outline">
                          {sk}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <div className="grid gap-4 md:grid-cols-3">
                    <div>
                      <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1.5">
                        Cấu trúc Heading
                      </h4>
                      <ul className="space-y-1 text-xs">
                        {brief.headingStructure.map((h, i) => (
                          <li key={i}>{h}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1.5">
                        Gợi ý Internal Link
                      </h4>
                      <ul className="list-disc pl-4 space-y-1 text-xs">
                        {brief.internalLinkSuggestions.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1.5">
                        Technical SEO Checklist
                      </h4>
                      <ul className="list-disc pl-4 space-y-1 text-xs">
                        {brief.technicalRecommendations.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
