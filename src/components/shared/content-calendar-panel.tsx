"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Loader2,
  XCircle,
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
import { formatDateTime, zonedLocalDateTimeToIso } from "@/lib/utils";

export interface CalendarEntryRow {
  id: string;
  contentItemId: string;
  contentTitle: string;
  approvedVersion: number;
  channel: string;
  scheduledFor: string | Date;
  timezone: string;
  status: string;
  notes: string;
  createdAt: string | Date;
}

export interface ApprovedContentOption {
  id: string;
  title: string;
  channel: string;
  approvedVersion: number | null;
}

interface ContentCalendarPanelProps {
  workspaceId: string;
  timezone: string;
  canSchedule: boolean;
  entries: CalendarEntryRow[];
  approvedContents: ApprovedContentOption[];
}

export function ContentCalendarPanel({
  workspaceId,
  timezone,
  canSchedule,
  entries: initialEntries,
  approvedContents,
}: ContentCalendarPanelProps) {
  const router = useRouter();
  const [entries, setEntries] = React.useState(initialEntries);
  const [contentItemId, setContentItemId] = React.useState(
    approvedContents[0]?.id ?? "",
  );
  const [scheduledFor, setScheduledFor] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    setEntries(initialEntries);
  }, [initialEntries]);

  React.useEffect(() => {
    setContentItemId((prev) => {
      if (prev && approvedContents.some((c) => c.id === prev)) {
        return prev;
      }
      return approvedContents[0]?.id ?? "";
    });
  }, [approvedContents]);

  async function handleSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!contentItemId || !scheduledFor) return;
    const iso = zonedLocalDateTimeToIso(scheduledFor, timezone);
    if (!iso) {
      setError("Thời điểm xuất bản không hợp lệ.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/calendar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentItemId,
          scheduledFor: iso,
          timezone,
          notes,
        }),
      });
      const json = (await res.json()) as {
        data?: { entry: { id: string } };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể lên lịch bài viết.");
        return;
      }
      setScheduledFor("");
      setNotes("");
      setSuccess("Đã lên lịch đăng bài thành công!");
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi lên lịch đăng bài.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(entryId: string) {
    setCancellingId(entryId);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/calendar/${entryId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        setError("Không thể hủy lịch đăng bài.");
        return;
      }
      setEntries((prev) =>
        prev.map((e) => (e.id === entryId ? { ...e, status: "cancelled" } : e)),
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi hủy lịch.");
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <CalendarDays className="h-6 w-6 text-primary" />
            Lịch đăng bài (Content Calendar)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chỉ chấp nhận các phiên bản nội dung đã được{" "}
            <strong>con người phê duyệt (APPROVED)</strong>. Múi giờ mặc định:{" "}
            <code>{timezone}</code>.
          </p>
        </div>
        <Badge variant="outline">{entries.length} lịch đăng</Badge>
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

      {canSchedule && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Lên lịch bài viết đã duyệt</CardTitle>
            <CardDescription>
              Lưu ý: Việc đẩy bài tự động lên Facebook/TikTok/Website CMS sẽ
              được kích hoạt khi tích hợp OAuth ở Phase 6.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {approvedContents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa có bài viết nào ở trạng thái <strong>Đã phê duyệt</strong>.
                Hãy sang <strong>Content Studio</strong> chạy Quality Gate và
                phê duyệt trước.
              </p>
            ) : (
              <form onSubmit={handleSchedule} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="cal-content">Bài viết đã phê duyệt *</Label>
                    <select
                      id="cal-content"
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
                    <Label htmlFor="cal-time">Thời điểm xuất bản *</Label>
                    <Input
                      id="cal-time"
                      type="datetime-local"
                      value={scheduledFor}
                      onChange={(e) => setScheduledFor(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cal-notes">Ghi chú xuất bản</Label>
                    <Input
                      id="cal-notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="VD: Khung giờ vàng 19:30"
                    />
                  </div>
                </div>
                <Button type="submit" disabled={submitting}>
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CalendarDays className="h-4 w-4" />
                  )}
                  Đặt lịch xuất bản
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Danh sách lịch đăng bài</CardTitle>
        </CardHeader>
        <CardContent>
          {entries.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Chưa có lịch đăng bài nào.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Bài viết</th>
                    <th className="py-2 pr-3">Kênh</th>
                    <th className="py-2 pr-3">Phiên bản duyệt</th>
                    <th className="py-2 pr-3">Thời điểm đăng</th>
                    <th className="py-2 pr-3">Trạng thái</th>
                    <th className="py-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium">{entry.contentTitle}</p>
                        {entry.notes && (
                          <p className="text-xs text-muted-foreground">
                            {entry.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant="outline">{entry.channel}</Badge>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant="success">v{entry.approvedVersion}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {formatDateTime(entry.scheduledFor, entry.timezone)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          variant={
                            entry.status === "scheduled"
                              ? "default"
                              : entry.status === "cancelled"
                                ? "destructive"
                                : "success"
                          }
                        >
                          {entry.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        {canSchedule && entry.status === "scheduled" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={cancellingId === entry.id}
                            onClick={() => handleCancel(entry.id)}
                          >
                            <XCircle className="h-3.5 w-3.5 text-destructive" />
                            Hủy lịch
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
