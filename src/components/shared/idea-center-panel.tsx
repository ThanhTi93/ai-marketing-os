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

const WEBSITE_TABLE_TAG_RE = /\[Bảng Website:\s*([a-z0-9_]+)\]/i;

function extractWebsiteTable(idea: IdeaRow): string {
  const m = WEBSITE_TABLE_TAG_RE.exec(idea.rationale || "");
  return m?.[1]?.trim().toLowerCase() || "blog_posts";
}

function normalizeIdeaChannel(raw: string): "website" | "facebook" | "tiktok" | "multi_channel" {
  const c = (raw || "").trim().toLowerCase();
  if (c === "website" || c === "landing_page") return "website";
  if (c === "facebook") return "facebook";
  if (c === "tiktok") return "tiktok";
  return "multi_channel";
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
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [cleaningRejected, setCleaningRejected] = React.useState(false);
  const [viewTab, setViewTab] = React.useState<
    "active" | "in_production" | "rejected"
  >("active");
  const [channelTab, setChannelTab] = React.useState<
    "all" | "website" | "facebook" | "tiktok" | "multi_channel"
  >("all");
  const [websiteTableTab, setWebsiteTableTab] = React.useState<string>("all");
  const [connectedWebsiteTables, setConnectedWebsiteTables] = React.useState<
    string[]
  >([]);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/v1/workspaces/${workspaceId}/integrations`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then(
        async (json: {
          data?: {
            integrations?: Array<{
              id: string;
              platform: string;
              mode: string;
              status: string;
            }>;
          };
        }) => {
          const webInt = json?.data?.integrations?.find(
            (i) =>
              i.platform === "website_cms" &&
              i.mode === "live" &&
              i.status === "active",
          );
          if (!webInt || !active) return;
          const colRes = await fetch(
            `/api/v1/workspaces/${workspaceId}/integrations/${webInt.id}/cms-collections`,
            { cache: "no-store" },
          );
          const colJson = (await colRes.json().catch(() => null)) as {
            data?: { collections?: Record<string, unknown[]> };
          } | null;
          if (!active || !colJson?.data?.collections) return;
          setConnectedWebsiteTables(Object.keys(colJson.data.collections));
        },
      )
      .catch(() => {
        // Non-fatal: still derive tables directly from idea tags
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  const activeIdeas = React.useMemo(
    () =>
      ideas.filter(
        (i) => i.status !== "rejected" && i.status !== "in_production",
      ),
    [ideas],
  );
  const inProductionIdeas = React.useMemo(
    () => ideas.filter((i) => i.status === "in_production"),
    [ideas],
  );
  const rejectedIdeas = React.useMemo(
    () => ideas.filter((i) => i.status === "rejected"),
    [ideas],
  );
  const statusScopedIdeas = React.useMemo(
    () =>
      viewTab === "in_production"
        ? inProductionIdeas
        : viewTab === "rejected"
          ? rejectedIdeas
          : activeIdeas,
    [viewTab, inProductionIdeas, rejectedIdeas, activeIdeas],
  );

  const channelCounts = React.useMemo(() => {
    const counts = {
      all: statusScopedIdeas.length,
      website: 0,
      facebook: 0,
      tiktok: 0,
      multi_channel: 0,
    };
    for (const item of statusScopedIdeas) {
      counts[normalizeIdeaChannel(item.channel)] += 1;
    }
    return counts;
  }, [statusScopedIdeas]);

  const websiteTableGroups = React.useMemo(() => {
    const countMap = new Map<string, number>();
    for (const tbl of connectedWebsiteTables) {
      countMap.set(tbl.toLowerCase(), 0);
    }
    for (const item of statusScopedIdeas) {
      if (normalizeIdeaChannel(item.channel) !== "website") continue;
      const tbl = extractWebsiteTable(item);
      countMap.set(tbl, (countMap.get(tbl) ?? 0) + 1);
    }
    // Sort: tables with ideas first (desc), then connected tables alphabetically
    return Array.from(countMap.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });
  }, [connectedWebsiteTables, statusScopedIdeas]);

  const visibleIdeas = React.useMemo(() => {
    return statusScopedIdeas.filter((item) => {
      const ch = normalizeIdeaChannel(item.channel);
      if (channelTab !== "all" && ch !== channelTab) return false;
      if (channelTab === "website" && websiteTableTab !== "all") {
        return extractWebsiteTable(item) === websiteTableTab;
      }
      return true;
    });
  }, [statusScopedIdeas, channelTab, websiteTableTab]);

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

  async function handleDelete(ideaId: string) {
    setDeletingId(ideaId);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/ideas/${ideaId}`,
        { method: "DELETE" },
      );
      const json = (await res.json()) as {
        data?: { deletedId: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể xóa ý tưởng.");
        return;
      }
      setIdeas((prev) => prev.filter((i) => i.id !== ideaId));
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi xóa ý tưởng.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCleanRejected() {
    if (rejectedIdeas.length === 0) return;
    setCleaningRejected(true);
    setError(null);
    try {
      const ids = rejectedIdeas.map((i) => i.id);
      const results = await Promise.all(
        ids.map((id) =>
          fetch(`/api/v1/workspaces/${workspaceId}/ideas/${id}`, {
            method: "DELETE",
          }).then((r) => (r.ok ? id : null)),
        ),
      );
      const deletedSet = new Set(results.filter((id): id is string => id !== null));
      setIdeas((prev) => prev.filter((i) => !deletedSet.has(i.id)));
      setViewTab("active");
      if (deletedSet.size > 0) {
        setSuccess(`Đã xóa hẳn ${deletedSet.size} ý tưởng đã loại.`);
        router.refresh();
      }
    } catch {
      setError("Lỗi kết nối khi dọn các ý tưởng đã loại.");
    } finally {
      setCleaningRejected(false);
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
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={viewTab === "active" ? "secondary" : "ghost"}
            onClick={() => setViewTab("active")}
          >
            Chờ viết ({activeIdeas.length})
          </Button>
          {inProductionIdeas.length > 0 && (
            <Button
              size="sm"
              variant={viewTab === "in_production" ? "secondary" : "ghost"}
              onClick={() => setViewTab("in_production")}
            >
              Đã đưa sang Studio ({inProductionIdeas.length})
            </Button>
          )}
          {rejectedIdeas.length > 0 && (
            <>
              <Button
                size="sm"
                variant={viewTab === "rejected" ? "secondary" : "ghost"}
                onClick={() => setViewTab("rejected")}
              >
                Đã loại cũ ({rejectedIdeas.length})
              </Button>
              {canWrite && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleCleanRejected}
                  disabled={cleaningRejected}
                  className="text-red-600 hover:text-red-700 dark:text-red-400"
                >
                  {cleaningRejected ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Dọn sạch đã loại ({rejectedIdeas.length})
                </Button>
              )}
            </>
          )}
        </div>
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
                    suppressHydrationWarning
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

      {/* Channel & Website-Table Filter Tabs */}
      <div className="space-y-2.5 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold text-muted-foreground">
            Kênh:
          </span>
          {(
            [
              { key: "all", label: `Tất cả (${channelCounts.all})` },
              { key: "website", label: `🌐 Website (${channelCounts.website})` },
              { key: "facebook", label: `📘 Facebook (${channelCounts.facebook})` },
              { key: "tiktok", label: `🎵 TikTok (${channelCounts.tiktok})` },
              ...(channelCounts.multi_channel > 0
                ? [
                    {
                      key: "multi_channel" as const,
                      label: `✨ Đa kênh (${channelCounts.multi_channel})`,
                    },
                  ]
                : []),
            ] as const
          ).map((tab) => (
            <Button
              key={tab.key}
              type="button"
              size="sm"
              variant={channelTab === tab.key ? "default" : "outline"}
              className="h-7 px-2.5 text-xs"
              onClick={() => {
                setChannelTab(tab.key);
                if (tab.key !== "website") {
                  setWebsiteTableTab("all");
                }
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        {channelTab === "website" && websiteTableGroups.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5">
            <span className="mr-1 text-xs font-semibold text-muted-foreground">
              Bảng Website:
            </span>
            <Button
              type="button"
              size="sm"
              variant={websiteTableTab === "all" ? "secondary" : "ghost"}
              className="h-7 px-2.5 text-xs"
              onClick={() => setWebsiteTableTab("all")}
            >
              Tất cả bảng ({channelCounts.website})
            </Button>
            {websiteTableGroups.map(([tbl, count]) => (
              <Button
                key={tbl}
                type="button"
                size="sm"
                variant={websiteTableTab === tbl ? "secondary" : "ghost"}
                className="h-7 px-2.5 text-xs"
                onClick={() => setWebsiteTableTab(tbl)}
              >
                {tbl === "blog_posts" ? "📝" : "🗂️"} {tbl} ({count})
              </Button>
            ))}
          </div>
        )}
      </div>

      {visibleIdeas.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            {viewTab === "rejected"
              ? "Không còn ý tưởng nào trong mục đã loại."
              : viewTab === "in_production"
                ? "Chưa có ý tưởng nào đã chuyển sang Studio."
                : "Chưa có ý tưởng mới chờ viết. Hãy chạy AI Idea Generator ở trên."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleIdeas.map((idea) => {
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
                    {normalizeIdeaChannel(idea.channel) === "website" && (
                      <Badge variant="secondary">
                        {extractWebsiteTable(idea) === "blog_posts" ? "📝" : "🗂️"}{" "}
                        {extractWebsiteTable(idea)}
                      </Badge>
                    )}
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
                      {idea.status === "in_production" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => router.push("/content-studio")}
                        >
                          Mở Content Studio
                        </Button>
                      ) : (
                        <>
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
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(idea.id)}
                        disabled={deletingId === idea.id}
                        className="text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                      >
                        {deletingId === idea.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Loại & Xóa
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
