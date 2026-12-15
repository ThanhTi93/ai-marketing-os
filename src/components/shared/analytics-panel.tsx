"use client";

import { useState } from "react";
import {
  BarChart3,
  Bot,
  Coins,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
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
import { Textarea } from "@/components/ui/textarea";
import type {
  AnalyticsOverviewSnapshot,
  DailyMetricRow,
  GrowthExperimentRow,
  MarketingReportRow,
} from "@/modules/analytics/repository";
import {
  EXPERIMENT_STATUSES,
  METRIC_CHANNELS,
  REPORT_PERIODS,
  type ExperimentStatus,
  type MetricChannel,
  type ReportPeriod,
} from "@/modules/analytics/schemas";

interface AnalyticsPanelProps {
  workspaceId: string;
  canWrite: boolean;
  canExecuteAi: boolean;
  initialOverview: AnalyticsOverviewSnapshot;
  initialMetrics: DailyMetricRow[];
  initialReports: MarketingReportRow[];
  initialExperiments: GrowthExperimentRow[];
}

const CHANNEL_LABELS: Record<string, string> = {
  facebook: "Facebook",
  tiktok: "TikTok",
  website: "Website / SEO",
  email: "Email",
  all: "Tổng hợp",
  multi_channel: "Đa kênh",
};

const EXP_STATUS_LABELS: Record<ExperimentStatus, string> = {
  proposed: "Đề xuất",
  running: "Đang chạy",
  won: "Thành công",
  inconclusive: "Chưa rõ ràng",
  stopped: "Đã dừng",
};

function expBadgeVariant(
  status: string,
): "success" | "warning" | "secondary" | "destructive" {
  if (status === "won") return "success";
  if (status === "running") return "warning";
  if (status === "stopped") return "destructive";
  return "secondary";
}

function formatVnd(v: number): string {
  return `${v.toLocaleString("vi-VN")} ₫`;
}

export function AnalyticsPanel({
  workspaceId,
  canWrite,
  canExecuteAi,
  initialOverview,
  initialMetrics,
  initialReports,
  initialExperiments,
}: AnalyticsPanelProps) {
  const [overview, setOverview] =
    useState<AnalyticsOverviewSnapshot>(initialOverview);
  const [dailyMetrics, setDailyMetrics] =
    useState<DailyMetricRow[]>(initialMetrics);
  const [reports, setReports] = useState<MarketingReportRow[]>(initialReports);
  const [experiments, setExperiments] =
    useState<GrowthExperimentRow[]>(initialExperiments);

  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Report generator state
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("daily");
  const [reportAgent, setReportAgent] = useState<
    "growth-optimizer" | "data-analyst"
  >("growth-optimizer");
  const [reportFocus, setReportFocus] = useState("");

  // Daily metric form state
  const [showMetricForm, setShowMetricForm] = useState(false);
  const [metricDate, setMetricDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [metricChannel, setMetricChannel] =
    useState<MetricChannel>("facebook");
  const [impressions, setImpressions] = useState("1200");
  const [clicks, setClicks] = useState("85");
  const [engagements, setEngagements] = useState("140");
  const [leadsCount, setLeadsCount] = useState("6");
  const [conversionsCount, setConversionsCount] = useState("2");
  const [revenueVnd, setRevenueVnd] = useState("12000000");
  const [adSpendVnd, setAdSpendVnd] = useState("2000000");

  // New experiment form state
  const [showExpForm, setShowExpForm] = useState(false);
  const [expTitle, setExpTitle] = useState("");
  const [expChannel, setExpChannel] = useState("facebook");
  const [expHypothesis, setExpHypothesis] = useState("");
  const [expMetric, setExpMetric] = useState("CTR / Tỷ lệ điền form");
  const [expAction, setExpAction] = useState("");

  async function refreshAll(targetDays = days) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/analytics/overview?days=${targetDays}`,
        { cache: "no-store" },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể tải dữ liệu phân tích.");
      }
      setOverview(json.data.overview);
      setDailyMetrics(json.data.dailyMetrics);
      setReports(json.data.reports);
      setExperiments(json.data.experiments);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải dữ liệu.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGenerateReport(useAi: boolean) {
    setBusy("generate_report");
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/analytics/reports`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            period: reportPeriod,
            agentSlug: reportAgent,
            useAi,
            focusArea: reportFocus || undefined,
            autoCreateExperiments: true,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể tạo báo cáo.");
      }
      setReportFocus("");
      setSuccess(
        `Đã lập "${json.data.report.title}"${
          json.data.createdExperiments?.length
            ? ` và tự động đề xuất ${json.data.createdExperiments.length} thử nghiệm tăng trưởng mới!`
            : "."
        }`,
      );
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tạo báo cáo.");
    } finally {
      setBusy(null);
    }
  }

  async function handleUpsertMetric(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save_metric");
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/analytics/metrics`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            metricDate,
            channel: metricChannel,
            impressions: Number(impressions) || 0,
            clicks: Number(clicks) || 0,
            engagements: Number(engagements) || 0,
            leadsCount: Number(leadsCount) || 0,
            conversionsCount: Number(conversionsCount) || 0,
            revenueVnd: Number(revenueVnd) || 0,
            adSpendVnd: Number(adSpendVnd) || 0,
            source: "manual",
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể lưu số liệu kênh.");
      }
      setShowMetricForm(false);
      setSuccess(
        `Đã ghi nhận số liệu kênh ${CHANNEL_LABELS[metricChannel] ?? metricChannel} ngày ${metricDate}.`,
      );
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi lưu số liệu.");
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateExperiment(e: React.FormEvent) {
    e.preventDefault();
    setBusy("create_exp");
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/analytics/experiments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: expTitle,
            channel: expChannel,
            hypothesis: expHypothesis,
            metricToTrack: expMetric,
            nextAction: expAction,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể tạo thử nghiệm.");
      }
      setExpTitle("");
      setExpHypothesis("");
      setExpAction("");
      setShowExpForm(false);
      setSuccess("Đã tạo thử nghiệm tăng trưởng mới.");
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tạo thử nghiệm.");
    } finally {
      setBusy(null);
    }
  }

  async function handleExperimentStatus(
    experimentId: string,
    status: ExperimentStatus,
  ) {
    setBusy(`exp:${experimentId}`);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/analytics/experiments/${experimentId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể cập nhật trạng thái.");
      }
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi cập nhật thử nghiệm.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Phân tích Hiệu quả &amp; Tối ưu Tăng trưởng
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tổng hợp số liệu thực tế từ Nội dung, Xuất bản, CRM, Chi phí AI &amp;
            Hiệu quả kênh; lập báo cáo và thử nghiệm tăng trưởng cùng AI Data
            Analyst &amp; Growth Optimizer.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={days}
            onChange={(e) => {
              const d = Number(e.target.value);
              setDays(d);
              void refreshAll(d);
            }}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value={7}>7 ngày qua</option>
            <option value={30}>30 ngày qua</option>
            <option value={90}>90 ngày qua</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => refreshAll()}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Làm mới
          </Button>
          {canWrite && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowMetricForm((v) => !v)}
            >
              <Plus className="h-4 w-4" />
              Nhập số liệu kênh
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {success}
        </div>
      )}

      {/* Top KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Nội dung &amp; Xuất bản ({days}d)</CardDescription>
            <BarChart3 className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {overview.content.totalContents} bài
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {overview.content.totalIdeas} ý tưởng •{" "}
              {overview.content.publishedJobs} đã xuất bản
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Chuyển đổi CRM &amp; Doanh thu</CardDescription>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {overview.crm.conversionRatePct}% ({overview.crm.wonLeads}/
              {overview.crm.totalLeads})
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Đã chốt: {formatVnd(overview.crm.wonValueVnd)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Hiệu quả Kênh (CTR / ROAS)</CardDescription>
            <Sparkles className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              CTR {overview.channelTotals.ctrPct}% • ROAS{" "}
              {overview.channelTotals.roas}x
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {overview.channelTotals.impressions.toLocaleString("vi-VN")} hiển
              thị • {overview.channelTotals.clicks.toLocaleString("vi-VN")} click
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Chi phí AI Agent ({days}d)</CardDescription>
            <Coins className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              ${overview.aiCost.totalCostUsd.toFixed(4)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {overview.aiCost.totalRuns} lượt •{" "}
              {overview.aiCost.totalTokens.toLocaleString("vi-VN")} tokens
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Optional Daily Channel Metric Input Form */}
      {showMetricForm && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Ghi nhận Số liệu Hiệu quả Kênh theo ngày
            </CardTitle>
            <CardDescription>
              Dùng để nhập số liệu thực tế từ Facebook Insights, TikTok Studio,
              GA4/GSC hoặc đồng bộ từ n8n.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleUpsertMetric}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="space-y-1">
                <label className="text-xs font-medium">Ngày</label>
                <Input
                  type="date"
                  required
                  value={metricDate}
                  onChange={(e) => setMetricDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Kênh</label>
                <select
                  value={metricChannel}
                  onChange={(e) =>
                    setMetricChannel(e.target.value as MetricChannel)
                  }
                  className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {METRIC_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {CHANNEL_LABELS[ch] ?? ch}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Hiển thị (Impressions)</label>
                <Input
                  type="number"
                  min={0}
                  value={impressions}
                  onChange={(e) => setImpressions(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Lượt nhấp (Clicks)</label>
                <Input
                  type="number"
                  min={0}
                  value={clicks}
                  onChange={(e) => setClicks(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Tương tác</label>
                <Input
                  type="number"
                  min={0}
                  value={engagements}
                  onChange={(e) => setEngagements(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Leads / Chuyển đổi</label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    min={0}
                    value={leadsCount}
                    onChange={(e) => setLeadsCount(e.target.value)}
                    placeholder="Leads"
                  />
                  <Input
                    type="number"
                    min={0}
                    value={conversionsCount}
                    onChange={(e) => setConversionsCount(e.target.value)}
                    placeholder="Đơn"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Doanh thu (VND)</label>
                <Input
                  type="number"
                  min={0}
                  value={revenueVnd}
                  onChange={(e) => setRevenueVnd(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Chi phí Ads (VND)</label>
                <Input
                  type="number"
                  min={0}
                  value={adSpendVnd}
                  onChange={(e) => setAdSpendVnd(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowMetricForm(false)}
                >
                  Hủy
                </Button>
                <Button type="submit" disabled={busy === "save_metric"}>
                  {busy === "save_metric" && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Lưu số liệu
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Channel Performance Breakdown */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Hiệu quả theo từng Kênh ({days} ngày qua)
          </CardTitle>
          <CardDescription>
            Tổng hợp từ bảng <code>daily_metrics</code> ({dailyMetrics.length}{" "}
            bản ghi gần nhất).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.byChannel.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Chưa có số liệu kênh nào được ghi nhận. Bấm &ldquo;Nhập số liệu kênh&rdquo;
              hoặc đồng bộ từ n8n/GA4.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Kênh</th>
                    <th className="py-2 pr-3">Hiển thị</th>
                    <th className="py-2 pr-3">Clicks</th>
                    <th className="py-2 pr-3">Tương tác</th>
                    <th className="py-2 pr-3">Leads</th>
                    <th className="py-2 pr-3">Doanh thu</th>
                    <th className="py-2">Chi phí Ads</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {overview.byChannel.map((row) => (
                    <tr key={row.channel}>
                      <td className="py-2 pr-3 font-medium">
                        {CHANNEL_LABELS[row.channel] ?? row.channel}
                      </td>
                      <td className="py-2 pr-3">
                        {row.impressions.toLocaleString("vi-VN")}
                      </td>
                      <td className="py-2 pr-3">
                        {row.clicks.toLocaleString("vi-VN")}
                      </td>
                      <td className="py-2 pr-3">
                        {row.engagements.toLocaleString("vi-VN")}
                      </td>
                      <td className="py-2 pr-3">{row.leadsCount}</td>
                      <td className="py-2 pr-3 font-medium text-emerald-600 dark:text-emerald-400">
                        {formatVnd(row.revenueVnd)}
                      </td>
                      <td className="py-2">{formatVnd(row.adSpendVnd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* AI Growth Reports & Growth Experiments */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* AI Reports */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              <CardTitle className="text-base">
                Báo cáo AI Data Analyst &amp; Growth Optimizer
              </CardTitle>
            </div>
            <CardDescription>
              Phân tích số liệu thực tế từ PostgreSQL, chỉ ra nguyên nhân gốc và
              tự động đề xuất thử nghiệm tăng trưởng cho chu kỳ tiếp theo.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2.5 rounded-lg border border-border p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={reportPeriod}
                  onChange={(e) =>
                    setReportPeriod(e.target.value as ReportPeriod)
                  }
                  className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {REPORT_PERIODS.map((p) => (
                    <option key={p} value={p}>
                      Chu kỳ:{" "}
                      {p === "daily"
                        ? "Hàng ngày"
                        : p === "weekly"
                          ? "Hàng tuần"
                          : "Hàng tháng"}
                    </option>
                  ))}
                </select>
                <select
                  value={reportAgent}
                  onChange={(e) =>
                    setReportAgent(
                      e.target.value as "growth-optimizer" | "data-analyst",
                    )
                  }
                  className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="growth-optimizer">AI Growth Optimizer</option>
                  <option value="data-analyst">AI Data Analyst</option>
                </select>
              </div>
              <Input
                placeholder="Trọng tâm phân tích (tùy chọn, VD: tối ưu tỷ lệ khách hàng đăng ký từ Facebook/Website)..."
                value={reportFocus}
                onChange={(e) => setReportFocus(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                {canExecuteAi && (
                  <Button
                    size="sm"
                    disabled={busy === "generate_report"}
                    onClick={() => handleGenerateReport(true)}
                  >
                    {busy === "generate_report" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Lập báo cáo bằng AI
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === "generate_report"}
                  onClick={() => handleGenerateReport(false)}
                >
                  Tổng hợp nhanh (Không tốn token)
                </Button>
              </div>
            </div>

            {reports.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Chưa có báo cáo nào. Hãy bấm &ldquo;Lập báo cáo bằng AI&rdquo; để bắt đầu.
              </p>
            ) : (
              <div className="space-y-3">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="space-y-2 rounded-lg border border-border p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {rep.title}
                      </span>
                      <Badge variant="outline">{rep.agentSlug}</Badge>
                    </div>
                    <p className="text-muted-foreground">
                      {rep.decisionSummary}
                    </p>
                    {rep.keyFindings.length > 0 && (
                      <div>
                        <p className="font-medium text-foreground">
                          Phát hiện chính:
                        </p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                          {rep.keyFindings.map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {rep.nextCyclePriorities.length > 0 && (
                      <div>
                        <p className="font-medium text-foreground">
                          Ưu tiên chu kỳ tới:
                        </p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                          {rep.nextCyclePriorities.map((p, i) => (
                            <li key={i}>{p}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Growth Experiments */}
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">
                  Thử nghiệm Tăng trưởng ({experiments.length})
                </CardTitle>
              </div>
              <CardDescription>
                Quản lý giả thuyết A/B và hành động tối ưu tỷ lệ chuyển đổi.
              </CardDescription>
            </div>
            {canWrite && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowExpForm((v) => !v)}
              >
                <Plus className="h-4 w-4" />
                Thêm
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {showExpForm && canWrite && (
              <form
                onSubmit={handleCreateExperiment}
                className="space-y-2.5 rounded-lg border border-border p-3"
              >
                <Input
                  required
                  placeholder="Tên thử nghiệm (VD: Test Hook video 3s đầu về học IT cho người mới)"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    placeholder="Kênh (facebook / tiktok / website)"
                    value={expChannel}
                    onChange={(e) => setExpChannel(e.target.value)}
                  />
                  <Input
                    required
                    placeholder="Chỉ số đo lường (CTR, Lead/ngày...)"
                    value={expMetric}
                    onChange={(e) => setExpMetric(e.target.value)}
                  />
                </div>
                <Textarea
                  required
                  rows={2}
                  placeholder="Giả thuyết tăng trưởng..."
                  value={expHypothesis}
                  onChange={(e) => setExpHypothesis(e.target.value)}
                />
                <Input
                  required
                  placeholder="Hành động triển khai tiếp theo..."
                  value={expAction}
                  onChange={(e) => setExpAction(e.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowExpForm(false)}
                  >
                    Hủy
                  </Button>
                  <Button type="submit" size="sm" disabled={busy === "create_exp"}>
                    Lưu thử nghiệm
                  </Button>
                </div>
              </form>
            )}

            {experiments.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Chưa có thử nghiệm tăng trưởng nào. Bấm &ldquo;Lập báo cáo bằng AI&rdquo;
                để AI tự đề xuất hoặc thêm thủ công.
              </p>
            ) : (
              <div className="space-y-3">
                {experiments.map((exp) => (
                  <div
                    key={exp.id}
                    className="space-y-2 rounded-lg border border-border p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-semibold text-foreground">{exp.title}</p>
                      <Badge variant={expBadgeVariant(exp.status)}>
                        {EXP_STATUS_LABELS[exp.status as ExperimentStatus] ??
                          exp.status}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">{exp.hypothesis}</p>
                    <p className="text-muted-foreground">
                      <strong>Đo lường:</strong> {exp.metricToTrack} •{" "}
                      <strong>Hành động:</strong> {exp.nextAction}
                    </p>
                    {canWrite && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <select
                          aria-label="Trạng thái thử nghiệm"
                          value={exp.status}
                          disabled={busy === `exp:${exp.id}`}
                          onChange={(e) =>
                            handleExperimentStatus(
                              exp.id,
                              e.target.value as ExperimentStatus,
                            )
                          }
                          className="h-7 rounded border border-input bg-background px-2 text-xs"
                        >
                          {EXPERIMENT_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {EXP_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
