"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/utils";

export interface TrendRow {
  id: string;
  title: string;
  topic: string;
  sourceName: string;
  sourceUrl: string | null;
  brandRelevanceScore: number;
  summary: string;
  status: string;
  verified: boolean;
  createdAt: string | Date;
}

const STATUS_LABELS: Record<string, { label: string; variant: "outline" | "success" | "secondary" | "warning" }> = {
  new: { label: "Mới", variant: "outline" },
  shortlisted: { label: "Đã chọn lọc", variant: "success" },
  used: { label: "Đã sản xuất", variant: "secondary" },
  dismissed: { label: "Bỏ qua", variant: "warning" },
};

interface TrendExplorerPanelProps {
  workspaceId: string;
  timezone: string;
  canWrite: boolean;
  canRunAi: boolean;
  trends: TrendRow[];
}

export function TrendExplorerPanel({
  workspaceId,
  timezone,
  canWrite,
  canRunAi,
  trends: initialTrends,
}: TrendExplorerPanelProps) {
  const router = useRouter();
  const [trends, setTrends] = React.useState(initialTrends);
  const [aiTopic, setAiTopic] = React.useState("");
  const [aiLoading, setAiLoading] = React.useState(false);

  const [manualTitle, setManualTitle] = React.useState("");
  const [manualTopic, setManualTopic] = React.useState("");
  const [manualSource, setManualSource] = React.useState("");
  const [manualUrl, setManualUrl] = React.useState("");
  const [manualScore, setManualScore] = React.useState("80");
  const [manualSummary, setManualSummary] = React.useState("");
  const [manualLoading, setManualLoading] = React.useState(false);

  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    setTrends(initialTrends);
  }, [initialTrends]);

  async function handleAiDiscover(e: React.FormEvent) {
    e.preventDefault();
    setAiLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/trends`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "ai", topic: aiTopic }),
      });
      const json = (await res.json()) as {
        data?: { trends: TrendRow[] };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể săn xu hướng bằng AI.");
        return;
      }
      setTrends((prev) => [...json.data!.trends, ...prev]);
      setAiTopic("");
      setSuccess(`AI Trend Hunter đã đề xuất ${json.data.trends.length} xu hướng mới.`);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi chạy AI Trend Hunter.");
    } finally {
      setAiLoading(false);
    }
  }

  async function handleManualCreate(e: React.FormEvent) {
    e.preventDefault();
    setManualLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/trends`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: manualTitle,
          topic: manualTopic,
          sourceName: manualSource || "Manual Entry",
          sourceUrl: manualUrl.trim() || null,
          brandRelevanceScore: Number(manualScore) || 75,
          summary: manualSummary,
          verified: Boolean(manualUrl.trim()),
        }),
      });
      const json = (await res.json()) as {
        data?: { trend: TrendRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể lưu xu hướng.");
        return;
      }
      setTrends((prev) => [json.data!.trend, ...prev]);
      setManualTitle("");
      setManualTopic("");
      setManualSource("");
      setManualUrl("");
      setManualSummary("");
      setSuccess("Đã thêm xu hướng mới.");
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi lưu xu hướng.");
    } finally {
      setManualLoading(false);
    }
  }

  async function handleStatusChange(trendId: string, status: string) {
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/trends/${trendId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
      const json = (await res.json()) as {
        data?: { trend: TrendRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể cập nhật trạng thái xu hướng.");
        return;
      }
      setTrends((prev) =>
        prev.map((t) => (t.id === trendId ? json.data!.trend : t)),
      );
    } catch {
      setError("Lỗi kết nối khi cập nhật trạng thái.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <TrendingUp className="h-6 w-6 text-primary" />
            Khám phá xu hướng
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Phát hiện chủ đề nổi bật bằng <strong>AI Trend Hunter</strong> hoặc
            ghi nhận nguồn xu hướng thực tế, chấm điểm phù hợp thương hiệu.
          </p>
        </div>
        <Badge variant="outline">{trends.length} xu hướng</Badge>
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

      {(canRunAi || canWrite) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {canRunAi && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">AI Trend Hunter</CardTitle>
                <CardDescription>
                  Tự động gợi ý xu hướng ngành phù hợp Hồ sơ thương hiệu.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleAiDiscover} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="ai-trend-topic">Lĩnh vực / Chủ đề cần săn xu hướng *</Label>
                    <Input
                      id="ai-trend-topic"
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="VD: Marketing tự động cho ngành F&B / SaaS B2B"
                      required
                      minLength={3}
                    />
                  </div>
                  <Button type="submit" disabled={aiLoading || aiTopic.trim().length < 3}>
                    {aiLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Phân tích xu hướng bằng AI
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {canWrite && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Ghi nhận xu hướng thủ công</CardTitle>
                <CardDescription>
                  Lưu lại xu hướng kèm nguồn tham khảo (URL được kiểm tra chống SSRF).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleManualCreate} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                      placeholder="Tiêu đề xu hướng *"
                      required
                    />
                    <Input
                      value={manualTopic}
                      onChange={(e) => setManualTopic(e.target.value)}
                      placeholder="Chủ đề / Ngành *"
                      required
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Input
                      value={manualSource}
                      onChange={(e) => setManualSource(e.target.value)}
                      placeholder="Tên nguồn (VD: Google Trends)"
                    />
                    <Input
                      value={manualUrl}
                      onChange={(e) => setManualUrl(e.target.value)}
                      placeholder="https://... (tùy chọn)"
                      type="url"
                    />
                    <Input
                      value={manualScore}
                      onChange={(e) => setManualScore(e.target.value)}
                      placeholder="Điểm phù hợp (0-100)"
                      type="number"
                      min={0}
                      max={100}
                    />
                  </div>
                  <Textarea
                    rows={2}
                    value={manualSummary}
                    onChange={(e) => setManualSummary(e.target.value)}
                    placeholder="Tóm tắt góc khai thác nội dung cho thương hiệu..."
                  />
                  <Button type="submit" variant="outline" disabled={manualLoading}>
                    {manualLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    Thêm xu hướng
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {trends.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Chưa có xu hướng nào được lưu.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {trends.map((trend) => {
            const st = STATUS_LABELS[trend.status] ?? {
              label: trend.status,
              variant: "outline" as const,
            };
            return (
              <Card key={trend.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base leading-snug">
                      {trend.title}
                    </CardTitle>
                    <Badge variant="default">
                      {trend.brandRelevanceScore}/100
                    </Badge>
                  </div>
                  <CardDescription className="flex flex-wrap items-center gap-2">
                    <span>{trend.topic}</span>
                    <span>•</span>
                    <span>{trend.sourceName}</span>
                    <span>•</span>
                    <span>{formatDateTime(trend.createdAt, timezone)}</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {trend.summary && (
                    <p className="text-sm text-muted-foreground">{trend.summary}</p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant={st.variant}>{st.label}</Badge>
                      <Badge variant={trend.verified ? "success" : "outline"}>
                        {trend.verified ? "Có nguồn" : "AI đề xuất"}
                      </Badge>
                      {trend.sourceUrl &&
                        /^https?:\/\//i.test(trend.sourceUrl) && (
                          <a
                            href={trend.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            Nguồn <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                    </div>
                    {canWrite && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleStatusChange(trend.id, "shortlisted")}
                          disabled={trend.status === "shortlisted"}
                        >
                          Chọn lọc
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleStatusChange(trend.id, "dismissed")}
                          disabled={trend.status === "dismissed"}
                        >
                          Bỏ qua
                        </Button>
                      </div>
                    )}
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
