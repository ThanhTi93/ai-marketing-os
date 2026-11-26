"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Lightbulb,
  Loader2,
  PenTool,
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
import { formatDateTime } from "@/lib/utils";

export interface IdeaRow {
  id: string;
  campaignId: string | null;
  title: string;
  channel: string;
  targetPersona: string;
  hook: string;
  cta: string;
  score: number;
  rationale: string;
  isDuplicate: boolean;
  status: string;
  createdAt: string | Date;
}

export interface CampaignOption {
  id: string;
  name: string;
}

const IDEA_STATUS: Record<
  string,
  { label: string; variant: "outline" | "success" | "secondary" | "destructive" }
> = {
  new: { label: "Mới", variant: "outline" },
  selected: { label: "Đã chọn", variant: "success" },
  in_production: { label: "Đang sản xuất", variant: "secondary" },
  rejected: { label: "Loại bỏ", variant: "destructive" },
};

interface IdeaCenterPanelProps {
  workspaceId: string;
  timezone: string;
  canWrite: boolean;
  canRunAi: boolean;
  ideas: IdeaRow[];
  campaigns: CampaignOption[];
}

export function IdeaCenterPanel({
  workspaceId,
  timezone,
  canWrite,
  canRunAi,
  ideas: initialIdeas,
  campaigns,
}: IdeaCenterPanelProps) {
  const router = useRouter();
  const [ideas, setIdeas] = React.useState(initialIdeas);
  const [topic, setTopic] = React.useState("");
  const [desiredCount, setDesiredCount] = React.useState("10");
  const [campaignId, setCampaignId] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [producingId, setProducingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    setIdeas(initialIdeas);
  }, [initialIdeas]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/ideas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic,
          desiredCount: Number(desiredCount) || 10,
          campaignId: campaignId || null,
        }),
      });
      const json = (await res.json()) as {
        data?: { ideas: IdeaRow[]; duplicatesDetected: number };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể sinh ý tưởng nội dung.");
        return;
      }
      setIdeas((prev) => [...json.data!.ideas, ...prev]);
      setTopic("");
      setSuccess(
        `Đã sinh ${json.data.ideas.length} ý tưởng (phát hiện ${json.data.duplicatesDetected} ý tưởng trùng lặp và tự động gắn cờ).`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi chạy AI Idea Generator.");
    } finally {
      setLoading(false);
    }
  }

  async function handleStatus(ideaId: string, status: string) {
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/ideas/${ideaId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
      const json = (await res.json()) as {
        data?: { idea: IdeaRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể cập nhật trạng thái ý tưởng.");
        return;
      }
      setIdeas((prev) =>
        prev.map((i) => (i.id === ideaId ? json.data!.idea : i)),
      );
    } catch {
      setError("Lỗi kết nối khi cập nhật ý tưởng.");
    }
  }

  async function handleSendToStudio(idea: IdeaRow) {
    setProducingId(idea.id);
    setError(null);
    setSuccess(null);
    const channel =
      idea.channel === "tiktok" ||
      idea.channel === "website" ||
      idea.channel === "landing_page"
        ? idea.channel
        : "facebook";
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/contents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ai",
          channel,
          ideaId: idea.id,
          campaignId: idea.campaignId,
          title: idea.title,
          prompt: `Triển khai bài viết hoàn chỉnh cho kênh ${channel} từ ý tưởng: ${idea.title}`,
          targetAudience: idea.targetPersona,
        }),
      });
      const json = (await res.json()) as {
        data?: { item: { id: string; title: string } };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(
          json.error?.message ?? "Không thể chuyển ý tưởng sang Content Studio.",
        );
        return;
      }
      setIdeas((prev) =>
        prev.map((i) =>
          i.id === idea.id ? { ...i, status: "in_production" } : i,
        ),
      );
      setSuccess(
        `Đã sinh bài viết "${json.data.item.title}" từ ý tưởng! Đang chuyển tới Content Studio...`,
      );
      router.push(`/content-studio?selected=${json.data.item.id}`);
    } catch {
      setError("Lỗi kết nối khi sinh bài viết.");
    } finally {
      setProducingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Lightbulb className="h-6 w-6 text-amber-500" />
            Trung tâm ý tưởng (Idea Center)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sinh hàng loạt ý tưởng bằng <strong>AI Idea Generator</strong>, tự
            động chống trùng lặp tiếng Việt chuẩn hóa, chấm điểm và chuyển thẳng
            sang Content Studio.
          </p>
        </div>
        <Badge variant="outline">{ideas.length} ý tưởng</Badge>
      </div>

      {canRunAi && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sinh ý tưởng nội dung mới</CardTitle>
            <CardDescription>
              Đề xuất mặc định 10 ý tưởng/lượt, chống trùng lặp với toàn bộ ý
              tưởng đã lưu trong workspace.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleGenerate} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="md:col-span-2 space-y-1.5">
                  <Label htmlFor="idea-topic">Chủ đề / Góc khai thác *</Label>
                  <Input
                    id="idea-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="VD: Ra mắt tính năng AI tự động hóa marketing cho SMEs"
                    required
                    minLength={3}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="idea-count">Số lượng (1–15)</Label>
                  <Input
                    id="idea-count"
                    type="number"
                    min={1}
                    max={15}
                    value={desiredCount}
                    onChange={(e) => setDesiredCount(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="idea-campaign">Chiến dịch (tùy chọn)</Label>
                  <select
                    id="idea-campaign"
                    value={campaignId}
                    onChange={(e) => setCampaignId(e.target.value)}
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
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Sinh ý tưởng & Chống trùng lặp
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {ideas.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Chưa có ý tưởng nào. Hãy chạy AI Idea Generator ở trên.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {ideas.map((idea) => {
            const st = IDEA_STATUS[idea.status] ?? {
              label: idea.status,
              variant: "outline" as const,
            };
            return (
              <Card
                key={idea.id}
                className={idea.isDuplicate ? "opacity-75 border-dashed" : undefined}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base leading-snug">
                      {idea.title}
                    </CardTitle>
                    <Badge variant={idea.score >= 85 ? "success" : "secondary"}>
                      {idea.score}/100
                    </Badge>
                  </div>
                  <CardDescription className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline">{idea.channel}</Badge>
                    <Badge variant={st.variant}>{st.label}</Badge>
                    {idea.isDuplicate && (
                      <Badge variant="warning">Trùng lặp</Badge>
                    )}
                    <span className="text-xs">
                      • {formatDateTime(idea.createdAt, timezone)}
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5 text-sm">
                  {idea.targetPersona && (
                    <p className="text-xs text-muted-foreground">
                      <strong>Persona:</strong> {idea.targetPersona}
                    </p>
                  )}
                  {idea.hook && (
                    <p className="text-xs">
                      <strong>Hook:</strong> {idea.hook}
                    </p>
                  )}
                  {idea.cta && (
                    <p className="text-xs">
                      <strong>CTA:</strong> {idea.cta}
                    </p>
                  )}
                  {idea.rationale && (
                    <p className="text-xs text-muted-foreground">
                      {idea.rationale}
                    </p>
                  )}

                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      {canRunAi && !idea.isDuplicate && (
                        <Button
                          size="sm"
                          onClick={() => handleSendToStudio(idea)}
                          disabled={producingId === idea.id}
                        >
                          {producingId === idea.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <PenTool className="h-3.5 w-3.5" />
                          )}
                          Viết bài trong Studio
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleStatus(idea.id, "selected")}
                        disabled={idea.status === "selected"}
                      >
                        Chọn
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleStatus(idea.id, "rejected")}
                        disabled={idea.status === "rejected"}
                      >
                        Loại
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
