"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Megaphone,
  Plus,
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

export interface CampaignRow {
  id: string;
  name: string;
  slug: string;
  objective: string;
  targetAudience: string;
  channels: string[];
  status: string;
  startDate: string | Date | null;
  endDate: string | Date | null;
  contentCount: number;
  createdAt: string | Date;
}

const CHANNEL_OPTIONS = [
  { value: "facebook", label: "Facebook" },
  { value: "tiktok", label: "TikTok" },
  { value: "website", label: "Website / Blog" },
  { value: "landing_page", label: "Landing Page" },
] as const;

interface CampaignsPanelProps {
  workspaceId: string;
  timezone: string;
  canWrite: boolean;
  campaigns: CampaignRow[];
}

export function CampaignsPanel({
  workspaceId,
  timezone,
  canWrite,
  campaigns: initialCampaigns,
}: CampaignsPanelProps) {
  const router = useRouter();
  const [campaigns, setCampaigns] = React.useState(initialCampaigns);
  const [name, setName] = React.useState("");
  const [objective, setObjective] = React.useState("");
  const [targetAudience, setTargetAudience] = React.useState("");
  const [channels, setChannels] = React.useState<string[]>(["facebook"]);
  const [status, setStatus] = React.useState<"planning" | "active">("active");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCampaigns(initialCampaigns);
  }, [initialCampaigns]);

  function toggleChannel(ch: string) {
    setChannels((prev) =>
      prev.includes(ch)
        ? prev.length > 1
          ? prev.filter((c) => c !== ch)
          : prev
        : [...prev, ch],
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/campaigns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          objective,
          targetAudience,
          channels,
          status,
        }),
      });
      const json = (await res.json()) as {
        data?: { campaign: Omit<CampaignRow, "contentCount"> };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể tạo chiến dịch.");
        return;
      }
      setCampaigns((prev) => [
        { ...json.data!.campaign, contentCount: 0 },
        ...prev,
      ]);
      setName("");
      setObjective("");
      setTargetAudience("");
      setSuccess("Đã tạo chiến dịch marketing mới.");
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi tạo chiến dịch.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Megaphone className="h-6 w-6 text-primary" />
            Chiến dịch Marketing
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý chiến dịch đa kênh và liên kết trực tiếp với Ý tưởng & Bài
            viết trong Content Studio.
          </p>
        </div>
        <Badge variant="outline">{campaigns.length} chiến dịch</Badge>
      </div>

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tạo chiến dịch mới</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="camp-name">Tên chiến dịch *</Label>
                  <Input
                    id="camp-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Chiến dịch Ra mắt Q4 2026"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="camp-obj">Mục tiêu chính</Label>
                  <Input
                    id="camp-obj"
                    value={objective}
                    onChange={(e) => setObjective(e.target.value)}
                    placeholder="VD: 200 leads B2B đăng ký dùng thử"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="camp-aud">Đối tượng mục tiêu</Label>
                  <Input
                    id="camp-aud"
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value)}
                    placeholder="VD: Chủ doanh nghiệp & Marketing Manager"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Kênh triển khai:
                  </span>
                  {CHANNEL_OPTIONS.map((ch) => {
                    const active = channels.includes(ch.value);
                    return (
                      <button
                        key={ch.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleChannel(ch.value)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {ch.label}
                      </button>
                    );
                  })}
                </div>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as "planning" | "active")
                  }
                  className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  <option value="active">Đang chạy (Active)</option>
                  <option value="planning">Đang lập kế hoạch (Planning)</option>
                </select>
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

              <Button type="submit" disabled={loading || name.trim().length < 2}>
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Tạo chiến dịch
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {campaigns.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Chưa có chiến dịch nào.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {campaigns.map((camp) => (
            <Card key={camp.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{camp.name}</CardTitle>
                  <Badge
                    variant={camp.status === "active" ? "success" : "secondary"}
                  >
                    {camp.status}
                  </Badge>
                </div>
                <CardDescription>
                  Tạo lúc {formatDateTime(camp.createdAt, timezone)} •{" "}
                  <strong>{camp.contentCount}</strong> bài viết liên kết
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {camp.objective && (
                  <p>
                    <strong className="text-muted-foreground">Mục tiêu:</strong>{" "}
                    {camp.objective}
                  </p>
                )}
                {camp.targetAudience && (
                  <p>
                    <strong className="text-muted-foreground">Đối tượng:</strong>{" "}
                    {camp.targetAudience}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {camp.channels.map((ch) => (
                    <Badge key={ch} variant="outline">
                      {ch}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
