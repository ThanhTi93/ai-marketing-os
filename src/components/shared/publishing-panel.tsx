"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  History,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  Unlock,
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

export interface PublishAttemptRow {
  id: string;
  attemptNumber: number;
  status: string;
  httpStatus: number | null;
  externalPostId: string | null;
  errorMessage: string | null;
  durationMs: number;
  createdAt: string | Date;
}

export interface PublishingJobRow {
  id: string;
  contentItemId: string;
  contentTitle: string;
  approvedVersion: number;
  integrationId: string | null;
  integrationName: string | null;
  platform: string;
  executionMode: string;
  idempotencyKey: string;
  mediaUrl?: string | null;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  externalPostId: string | null;
  externalPostUrl: string | null;
  lastError: string | null;
  publishedAt: string | Date | null;
  createdAt: string | Date;
  updatedAt?: string | Date;
  attempts: PublishAttemptRow[];
}

export interface PublishableContentOption {
  id: string;
  title: string;
  channel: string;
  approvedVersion: number;
}

export interface PublishableIntegrationOption {
  id: string;
  displayName: string;
  platform: string;
  mode: string;
  accountIdentifier: string;
}

const PLATFORM_LABEL: Record<string, string> = {
  facebook: "Facebook Page",
  tiktok: "TikTok",
  website_cms: "Website CMS",
  ga4: "Google Analytics 4",
  gsc: "Google Search Console",
};

const JOB_STATUS_BADGE: Record<
  string,
  {
    label: string;
    variant: "success" | "destructive" | "warning" | "secondary" | "outline";
  }
> = {
  queued: { label: "Đang chờ", variant: "outline" },
  publishing: { label: "Đang xuất bản", variant: "secondary" },
  published: { label: "Đã xuất bản", variant: "success" },
  failed: { label: "Thất bại", variant: "destructive" },
  cancelled: { label: "Đã hủy", variant: "outline" },
};

function isChannelCompatible(contentChannel: string, platform: string): boolean {
  if (platform === "facebook") return contentChannel === "facebook";
  if (platform === "tiktok") return contentChannel === "tiktok";
  if (platform === "website_cms") {
    return contentChannel === "website" || contentChannel === "landing_page";
  }
  return false;
}

function generateAttemptIdempotencyKey(
  contentItemId: string,
  version: number,
  integrationId: string,
): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `pub-${contentItemId.slice(0, 8)}-v${version}-${integrationId.slice(0, 8)}-${rand}`;
}

interface PublishingPanelProps {
  workspaceId: string;
  timezone: string;
  canPublish: boolean;
  jobs: PublishingJobRow[];
  approvedContents: PublishableContentOption[];
  activeIntegrations: PublishableIntegrationOption[];
}

export function PublishingPanel({
  workspaceId,
  timezone,
  canPublish,
  jobs: initialJobs,
  approvedContents: initialApprovedContents,
  activeIntegrations,
}: PublishingPanelProps) {
  const router = useRouter();
  const [jobs, setJobs] = React.useState(initialJobs);
  const [approvedContents, setApprovedContents] = React.useState(
    initialApprovedContents,
  );
  const [contentItemId, setContentItemId] = React.useState(
    initialApprovedContents[0]?.id ?? "",
  );

  const selectedContent = approvedContents.find((c) => c.id === contentItemId);
  const compatibleIntegrations = React.useMemo(
    () =>
      selectedContent
        ? activeIntegrations.filter((i) =>
            isChannelCompatible(selectedContent.channel, i.platform),
          )
        : activeIntegrations,
    [selectedContent, activeIntegrations],
  );

  const [integrationId, setIntegrationId] = React.useState(
    compatibleIntegrations[0]?.id ?? "",
  );
  const [mediaUrl, setMediaUrl] = React.useState("");
  const [confirmLivePublish, setConfirmLivePublish] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [retryingId, setRetryingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    setJobs(initialJobs);
  }, [initialJobs]);

  React.useEffect(() => {
    setApprovedContents(initialApprovedContents);
    setContentItemId((prev) =>
      prev && initialApprovedContents.some((c) => c.id === prev)
        ? prev
        : (initialApprovedContents[0]?.id ?? ""),
    );
  }, [initialApprovedContents]);

  React.useEffect(() => {
    setIntegrationId((prev) => {
      if (prev && compatibleIntegrations.some((i) => i.id === prev)) {
        return prev;
      }
      return compatibleIntegrations[0]?.id ?? "";
    });
    setConfirmLivePublish(false);
  }, [compatibleIntegrations]);

  const selectedIntegration = compatibleIntegrations.find(
    (i) => i.id === integrationId,
  );
  const isLiveTarget = selectedIntegration?.mode === "live";

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!contentItemId || !integrationId) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const idemKey = generateAttemptIdempotencyKey(
        contentItemId,
        selectedContent?.approvedVersion ?? 1,
        integrationId,
      );
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/publishing/jobs`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idemKey,
          },
          body: JSON.stringify({
            contentItemId,
            integrationId,
            mediaUrl: mediaUrl.trim() || null,
            confirmLivePublish: isLiveTarget ? confirmLivePublish : false,
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { job: PublishingJobRow; deduplicated?: boolean };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể thực thi lệnh xuất bản.");
        return;
      }
      const returnedJob = json.data.job;
      const enrichedJob: PublishingJobRow = {
        ...returnedJob,
        contentTitle:
          returnedJob.contentTitle ?? selectedContent?.title ?? "Bài viết đã duyệt",
        integrationName:
          returnedJob.integrationName ?? selectedIntegration?.displayName ?? null,
        attempts: returnedJob.attempts ?? [],
      };
      setJobs((prev) => [
        enrichedJob,
        ...prev.filter((item) => item.id !== enrichedJob.id),
      ]);
      setConfirmLivePublish(false);
      setMediaUrl("");
      if (returnedJob.status === "published") {
        setSuccess(
          returnedJob.executionMode === "mock_sandbox"
            ? `Đã xuất bản kiểm thử [MOCK_SANDBOX] thành công (ID: ${returnedJob.externalPostId}) — KHÔNG đăng ra mạng xã hội thật; bài viết vẫn giữ trạng thái APPROVED để xuất bản LIVE khi sẵn sàng.`
            : `Đã xuất bản LIVE thành công! External Post ID: ${returnedJob.externalPostId}.`,
        );
      } else {
        setError(
          `Lệnh xuất bản thất bại: ${returnedJob.lastError ?? "Không rõ nguyên nhân"}. Bạn có thể bấm Thử lại (Retry).`,
        );
      }
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi gửi lệnh xuất bản.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetry(job: PublishingJobRow) {
    let confirmedLive = false;
    if (job.executionMode === "live") {
      confirmedLive = window.confirm(
        `XÁC NHẬN XUẤT BẢN THẬT (LIVE):\nBạn chắc chắn muốn thử lại (lần #${job.attemptCount + 1}) đăng bài "${job.contentTitle}" lên ${PLATFORM_LABEL[job.platform] ?? job.platform} (${job.integrationName ?? ""})?`,
      );
      if (!confirmedLive) return;
    }

    setRetryingId(job.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/publishing/jobs/${job.id}/retry`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "retry",
            confirmLivePublish: confirmedLive,
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { job: PublishingJobRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể thử lại lệnh xuất bản.");
        return;
      }
      const retried = json.data.job;
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {
                ...j,
                ...retried,
                contentTitle: j.contentTitle,
                integrationName: j.integrationName,
                attempts: retried.attempts ?? j.attempts,
              }
            : j,
        ),
      );
      if (retried.status === "published") {
        setSuccess(
          `Thử lại thành công! External ID: ${retried.externalPostId ?? "N/A"}`,
        );
      } else {
        setError(
          `Thử lại lần #${retried.attemptCount} thất bại: ${retried.lastError ?? "Không rõ nguyên nhân"}`,
        );
      }
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi retry lệnh xuất bản.");
    } finally {
      setRetryingId(null);
    }
  }

  async function handleRecoverStale(job: PublishingJobRow) {
    if (
      !window.confirm(
        `Giải phóng khóa lệnh đang treo cho bài "${job.contentTitle}"? Hãy kiểm tra nền tảng đích trước để tránh đăng trùng.`,
      )
    ) {
      return;
    }
    setRetryingId(job.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/publishing/jobs/${job.id}/retry`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "recover_stale" }),
        },
      );
      const json = (await res.json()) as {
        data?: { job: PublishingJobRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể giải phóng lệnh đang treo.");
        return;
      }
      const recovered = json.data.job;
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {
                ...j,
                ...recovered,
                contentTitle: j.contentTitle,
                integrationName: j.integrationName,
              }
            : j,
        ),
      );
      setSuccess(
        `Đã giải phóng khóa lệnh treo cho "${job.contentTitle}". Bạn có thể kiểm tra và thử lại nếu cần.`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi giải phóng khóa.");
    } finally {
      setRetryingId(null);
    }
  }

  const [checkingLiveIds, setCheckingLiveIds] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [deletingJobId, setDeletingJobId] = React.useState<string | null>(null);

  async function handleDeleteJob(job: PublishingJobRow) {
    if (deletingJobId) return;
    if (
      !window.confirm(
        `Xóa dòng lịch sử xuất bản "${job.contentTitle}" khỏi Hàng đợi Xuất bản? (Không xóa bài viết trên Website thật)`,
      )
    ) {
      return;
    }
    setDeletingJobId(job.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/publishing/jobs/${job.id}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(json?.error?.message ?? "Không thể xóa dòng lịch sử này.");
        return;
      }
      setJobs((prev) => prev.filter((j) => j.id !== job.id));
      setSuccess(`🗑️ Đã xóa dòng lịch sử xuất bản "${job.contentTitle}".`);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi xóa dòng lịch sử xuất bản.");
    } finally {
      setDeletingJobId(null);
    }
  }
  const [liveStatusByJobId, setLiveStatusByJobId] = React.useState<
    Record<
      string,
      { state: "live" | "deleted" | "error" | "unreachable"; httpStatus: number }
    >
  >({});

  async function handleCheckLiveUrl(job: PublishingJobRow) {
    if (!job.externalPostUrl || checkingLiveIds.has(job.id)) return;
    setCheckingLiveIds((prev) => new Set(prev).add(job.id));
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/publishing/jobs/${job.id}/check-live`,
        { method: "POST" },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: {
          state: "live" | "deleted" | "error" | "unreachable";
          httpStatus: number;
        };
      } | null;
      if (res.ok && json?.data) {
        setLiveStatusByJobId((prev) => ({
          ...prev,
          [job.id]: {
            state: json.data!.state,
            httpStatus: json.data!.httpStatus,
          },
        }));
      }
    } catch {
      // ignore
    } finally {
      setCheckingLiveIds((prev) => {
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
    }
  }

  async function handleCheckAllLiveUrls() {
    const checkable = jobs
      .filter(
        (j) =>
          j.status === "published" &&
          j.externalPostUrl &&
          /^https:\/\//i.test(j.externalPostUrl),
      )
      .slice(0, 12);
    await Promise.all(checkable.map((j) => handleCheckLiveUrl(j)));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Send className="h-6 w-6 text-primary" />
            Hàng đợi Xuất bản (Publishing Queue)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Xuất bản bài viết đã được <strong>con người phê duyệt (APPROVED)</strong>{" "}
            với cơ chế chống đăng trùng (Idempotency-Key), lưu External Post ID
            và lịch sử retry đầy đủ.
          </p>
        </div>
        <Badge variant="outline">{jobs.length} lệnh xuất bản</Badge>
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

      {canPublish && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Tạo lệnh xuất bản bài viết đã duyệt
            </CardTitle>
            <CardDescription>
              Chỉ hiển thị bài viết đã được con người phê duyệt (phiên bản mới nhất
              khớp <code>approvedVersion</code>). Hỗ trợ xuất bản đa kênh nhưng tự
              động chặn đăng trùng trên cùng 1 kênh.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {approvedContents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa có bài viết nào đạt trạng thái <strong>Đã phê duyệt</strong>.
                Hãy sang{" "}
                <Link href="/content-studio" className="text-primary underline">
                  Content Studio
                </Link>{" "}
                để kiểm định và phê duyệt trước.
              </p>
            ) : activeIntegrations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa có tài khoản kênh nào đang hoạt động. Hãy sang{" "}
                <Link href="/social-accounts" className="text-primary underline">
                  Tài khoản MXH
                </Link>{" "}
                để kết nối kênh (có thể chọn <code>MOCK_SANDBOX</code> để thử nghiệm).
              </p>
            ) : (
              <form onSubmit={handlePublish} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pub-content">Bài viết đã phê duyệt *</Label>
                    <select
                      id="pub-content"
                      value={contentItemId}
                      onChange={(e) => setContentItemId(e.target.value)}
                      className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                      required
                    >
                      {approvedContents.map((c) => (
                        <option key={c.id} value={c.id}>
                          [{c.channel}] {c.title} (v{c.approvedVersion})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pub-int">Kênh đích tương thích *</Label>
                    {compatibleIntegrations.length === 0 ? (
                      <p className="rounded-lg border border-amber-200 bg-amber-50/50 p-2 text-xs text-amber-800 dark:border-amber-900 dark:text-amber-300">
                        Chưa có kết nối tương thích với kênh{" "}
                        <strong>{selectedContent?.channel}</strong>. Hãy thêm ở{" "}
                        <Link href="/social-accounts" className="underline">
                          Tài khoản MXH
                        </Link>
                        .
                      </p>
                    ) : (
                      <select
                        id="pub-int"
                        value={integrationId}
                        onChange={(e) => setIntegrationId(e.target.value)}
                        className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                        required
                      >
                        {compatibleIntegrations.map((i) => (
                          <option key={i.id} value={i.id}>
                            [{i.mode === "live" ? "LIVE" : "MOCK_SANDBOX"}]{" "}
                            {i.displayName} ({i.accountIdentifier})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {selectedIntegration?.platform === "tiktok" && isLiveTarget && (
                  <div className="space-y-1.5">
                    <Label htmlFor="pub-media">
                      HTTPS Video URL (Bắt buộc cho TikTok LIVE) *
                    </Label>
                    <Input
                      id="pub-media"
                      type="url"
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      placeholder="https://cdn.example.com/videos/clip.mp4"
                      required
                    />
                  </div>
                )}

                {isLiveTarget && (
                  <label className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/30 p-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmLivePublish}
                      onChange={(e) => setConfirmLivePublish(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span className="text-red-800 dark:text-red-200">
                      <ShieldAlert className="inline h-3.5 w-3.5 mr-1" />
                      <strong>Xác nhận xuất bản THẬT (LIVE):</strong> Tôi xác
                      nhận đẩy phiên bản v{selectedContent?.approvedVersion} ra
                      nền tảng thật{" "}
                      <strong>{selectedIntegration?.displayName}</strong>.
                    </span>
                  </label>
                )}

                <Button
                  type="submit"
                  disabled={
                    submitting ||
                    !integrationId ||
                    (isLiveTarget && !confirmLivePublish)
                  }
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {isLiveTarget
                    ? "Xuất bản LIVE ngay"
                    : "Chạy xuất bản [MOCK_SANDBOX]"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Lịch sử Hàng đợi Xuất bản</CardTitle>
          {jobs.some(
            (j) =>
              j.status === "published" &&
              j.externalPostUrl &&
              /^https:\/\//i.test(j.externalPostUrl),
          ) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={checkingLiveIds.size > 0}
              onClick={() => void handleCheckAllLiveUrls()}
            >
              {checkingLiveIds.size > 0 ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang kiểm tra link...
                </>
              ) : (
                "🔍 Kiểm tra link live"
              )}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Chưa có lệnh xuất bản nào.
            </p>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => {
                const sb = JOB_STATUS_BADGE[job.status] ?? {
                  label: job.status,
                  variant: "outline" as const,
                };
                return (
                  <div
                    key={job.id}
                    className="rounded-xl border border-border p-4 space-y-2.5 text-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{job.contentTitle}</p>
                        <p className="text-xs text-muted-foreground">
                          v{job.approvedVersion} •{" "}
                          {PLATFORM_LABEL[job.platform] ?? job.platform} (
                          {job.integrationName ?? "Kênh đã gỡ"}) •{" "}
                          {formatDateTime(job.publishedAt ?? job.createdAt, timezone)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={
                            job.executionMode === "live" ? "default" : "secondary"
                          }
                          className="shrink-0 whitespace-nowrap"
                        >
                          {job.executionMode === "live" ? "LIVE" : "MOCK_SANDBOX"}
                        </Badge>
                        <Badge
                          variant={sb.variant}
                          className="shrink-0 whitespace-nowrap"
                        >
                          {sb.label}
                        </Badge>
                        {liveStatusByJobId[job.id]?.state === "deleted" && (
                          <Badge
                            variant="destructive"
                            className="shrink-0 whitespace-nowrap"
                          >
                            ⚠️ Đã bị xóa trên Website (HTTP{" "}
                            {liveStatusByJobId[job.id]?.httpStatus})
                          </Badge>
                        )}
                        {liveStatusByJobId[job.id]?.state === "live" && (
                          <Badge
                            variant="success"
                            className="shrink-0 whitespace-nowrap"
                          >
                            ✅ Đang hiển thị live
                          </Badge>
                        )}
                        {(liveStatusByJobId[job.id]?.state === "error" ||
                          liveStatusByJobId[job.id]?.state === "unreachable") && (
                          <Badge
                            variant="warning"
                            className="shrink-0 whitespace-nowrap"
                          >
                            ⚠️ Không kiểm tra được link
                          </Badge>
                        )}
                        {canPublish && job.status !== "publishing" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={deletingJobId === job.id}
                            onClick={() => void handleDeleteJob(job)}
                            className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
                          >
                            {deletingJobId === job.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              "🗑️ Xóa"
                            )}
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>
                        Lần thử: {job.attemptCount}/{job.maxAttempts}
                      </span>
                      {job.externalPostId && (
                        <span>
                          External ID: <code>{job.externalPostId}</code>
                        </span>
                      )}
                      {job.externalPostUrl &&
                        (/^https:\/\//i.test(job.externalPostUrl) ? (
                          <>
                            <a
                              href={job.externalPostUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              Mở bài đăng <ExternalLink className="h-3 w-3" />
                            </a>
                            <button
                              type="button"
                              disabled={checkingLiveIds.has(job.id)}
                              onClick={() => void handleCheckLiveUrl(job)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              {checkingLiveIds.has(job.id)
                                ? "Đang check..."
                                : "🔍 Kiểm tra live"}
                            </button>
                          </>
                        ) : (
                          <code>{job.externalPostUrl}</code>
                        ))}
                      {liveStatusByJobId[job.id]?.state === "deleted" && (
                        <Link
                          href={`/content-studio?selected=${job.contentItemId}`}
                          className="font-semibold text-amber-600 hover:underline dark:text-amber-400"
                        >
                          📋 Mở Studio để nhân bản & đăng lại →
                        </Link>
                      )}
                    </div>

                    {job.lastError && (
                      <p className="rounded bg-red-50 dark:bg-red-950/40 p-2 text-xs text-red-700 dark:text-red-300">
                        Lỗi: {job.lastError}
                      </p>
                    )}

                    {job.attempts && job.attempts.length > 0 && (
                      <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5 space-y-1">
                        <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                          <History className="h-3 w-3" />
                          Lịch sử lần thử ({job.attempts.length})
                        </p>
                        <ul className="space-y-1 text-[11px] text-muted-foreground">
                          {job.attempts.map((a) => (
                            <li
                              key={a.id}
                              className="flex flex-wrap items-center justify-between gap-2"
                            >
                              <span>
                                #{a.attemptNumber} •{" "}
                                <strong
                                  className={
                                    a.status === "succeeded"
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-red-600 dark:text-red-400"
                                  }
                                >
                                  {a.status === "succeeded"
                                    ? "Thành công"
                                    : "Thất bại"}
                                </strong>
                                {a.httpStatus ? ` (HTTP ${a.httpStatus})` : ""} •{" "}
                                {a.durationMs}ms
                                {a.errorMessage ? ` — ${a.errorMessage}` : ""}
                              </span>
                              <span>{formatDateTime(a.createdAt, timezone)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {canPublish &&
                        job.status === "failed" &&
                        job.attemptCount < job.maxAttempts && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={retryingId === job.id}
                            onClick={() => handleRetry(job)}
                          >
                            {retryingId === job.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            Thử lại (Retry)
                          </Button>
                        )}
                      {canPublish && job.status === "publishing" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={retryingId === job.id}
                          onClick={() => handleRecoverStale(job)}
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          Giải phóng khóa treo (&gt;2p)
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
