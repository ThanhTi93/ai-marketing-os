"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  SearchCheck,
  Sparkles,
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

export interface ResearchInsightItem {
  finding: string;
  evidence: string;
  brandRelevanceScore: number;
}

export interface ResearchSourceItem {
  title: string;
  reference: string;
  verified: boolean;
}

export interface ResearchReportRow {
  id: string;
  title: string;
  topic: string;
  marketSegment: string;
  summary: string;
  insights: ResearchInsightItem[];
  unmetNeeds: string[];
  sources: ResearchSourceItem[];
  limitations: string[];
  executionId: string | null;
  createdAt: string | Date;
}

interface MarketResearchPanelProps {
  workspaceId: string;
  timezone: string;
  canRun: boolean;
  reports: ResearchReportRow[];
}

export function MarketResearchPanel({
  workspaceId,
  timezone,
  canRun,
  reports: initialReports,
}: MarketResearchPanelProps) {
  const router = useRouter();
  const [reports, setReports] = React.useState(initialReports);
  const [topic, setTopic] = React.useState("");
  const [marketSegment, setMarketSegment] = React.useState("");
  const [context, setContext] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    setReports(initialReports);
  }, [initialReports]);

  async function handleRunResearch(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic,
          marketSegment,
          context: context.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        data?: { research: ResearchReportRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể chạy nghiên cứu thị trường.");
        return;
      }
      setReports((prev) => [json.data!.research, ...prev]);
      setTopic("");
      setMarketSegment("");
      setContext("");
      setSuccess("Đã hoàn tất báo cáo nghiên cứu thị trường bằng AI Market Researcher.");
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi gọi AI Market Researcher.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <SearchCheck className="h-6 w-6 text-primary" />
            Nghiên cứu thị trường
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sử dụng <strong>AI Market Researcher</strong> tự động kết hợp Hồ sơ
            doanh nghiệp & Kho tri thức để phân tích nhu cầu, khoảng trống thị
            trường và nguồn dẫn.
          </p>
        </div>
        <Badge variant="outline">{reports.length} báo cáo</Badge>
      </div>

      {canRun && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tạo nghiên cứu thị trường mới</CardTitle>
            <CardDescription>
              Chạy <code>market-researcher</code> (tự động grounding từ Hồ sơ
              thương hiệu & Knowledge Base).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRunResearch} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="research-topic">Chủ đề nghiên cứu *</Label>
                  <Input
                    id="research-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="VD: Hành vi mua phần mềm quản lý spa tại TP.HCM 2026"
                    required
                    minLength={3}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="research-segment">Phân khúc thị trường</Label>
                  <Input
                    id="research-segment"
                    value={marketSegment}
                    onChange={(e) => setMarketSegment(e.target.value)}
                    placeholder="VD: SMEs 5–50 nhân sự tại Việt Nam"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="research-context">Ngữ cảnh bổ sung (tùy chọn)</Label>
                <Textarea
                  id="research-context"
                  rows={2}
                  value={context}
                  onChange={(e) => setContext(e.target.value)}
                  placeholder="Thông tin giả thuyết, số liệu nội bộ hoặc câu hỏi cần kiểm chứng..."
                />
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

              <Button type="submit" disabled={loading || topic.trim().length < 3}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang phân tích...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Chạy AI Market Researcher
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {reports.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Chưa có báo cáo nghiên cứu thị trường nào. Hãy nhập chủ đề ở trên để
            chạy nghiên cứu đầu tiên.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {reports.map((report) => (
            <Card key={report.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg">{report.title}</CardTitle>
                    <CardDescription>
                      Chủ đề: {report.topic}
                      {report.marketSegment ? ` • Phân khúc: ${report.marketSegment}` : ""}
                      {" • "}
                      {formatDateTime(report.createdAt, timezone)}
                    </CardDescription>
                  </div>
                  {report.executionId && (
                    <Badge variant="outline">Run #{report.executionId.slice(0, 8)}</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {report.summary && (
                  <p className="text-sm leading-relaxed text-foreground">
                    {report.summary}
                  </p>
                )}

                {report.insights.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Phát hiện chính ({report.insights.length})
                    </h3>
                    <div className="grid gap-3 md:grid-cols-2">
                      {report.insights.map((ins, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium">{ins.finding}</p>
                            <Badge variant="secondary">
                              {ins.brandRelevanceScore}/100
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Bằng chứng: {ins.evidence}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  {report.unmetNeeds.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Nhu cầu chưa được đáp ứng
                      </h3>
                      <ul className="list-disc pl-5 text-sm space-y-1">
                        {report.unmetNeeds.map((need, idx) => (
                          <li key={idx}>{need}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {report.sources.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Nguồn dẫn & Xác minh
                      </h3>
                      <ul className="space-y-1 text-sm">
                        {report.sources.map((src, idx) => (
                          <li key={idx} className="flex items-center gap-2">
                            <Badge variant={src.verified ? "success" : "warning"}>
                              {src.verified ? "Đã xác minh" : "Chưa xác minh"}
                            </Badge>
                            <span className="truncate">
                              {src.title} ({src.reference})
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {report.limitations.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    <strong>Giới hạn dữ liệu:</strong>{" "}
                    {report.limitations.join(" • ")}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
