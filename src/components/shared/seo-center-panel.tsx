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

interface SeoCenterPanelProps {
  workspaceId: string;
  timezone: string;
  canWrite: boolean;
  canRunAi: boolean;
  keywords: SeoKeywordRow[];
  briefs: SeoBriefRow[];
}

export function SeoCenterPanel({
  workspaceId,
  timezone,
  canWrite,
  canRunAi,
  keywords: initialKeywords,
  briefs: initialBriefs,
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
