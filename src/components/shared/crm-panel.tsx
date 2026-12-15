"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCopy,
  History,
  Kanban,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Table2,
  UserCheck,
  X,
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
import { Textarea } from "@/components/ui/textarea";
import type {
  ConversationMessageRow,
  LeadOverviewMetrics,
  LeadRow,
} from "@/modules/crm/repository";
import {
  CONVERSATION_CHANNELS,
  LEAD_STAGES,
  MANUAL_ACTIVITY_TYPES,
  type ConversationChannel,
  type CrmAssistantSlug,
  type LeadStage,
} from "@/modules/crm/schemas";
import type { LeadDetailDto } from "@/modules/crm/service";

interface CrmPanelProps {
  workspaceId: string;
  canManage: boolean;
  canExecuteAi: boolean;
  initialLeads: LeadRow[];
  initialMetrics: LeadOverviewMetrics;
  initialLeadId?: string;
}

const STAGE_META: Record<
  LeadStage,
  { label: string; accent: string }
> = {
  new: { label: "Mới tiếp nhận", accent: "border-t-slate-400" },
  contacted: { label: "Đã liên hệ", accent: "border-t-sky-500" },
  qualified: { label: "Đủ điều kiện", accent: "border-t-indigo-500" },
  proposal: { label: "Gửi đề xuất", accent: "border-t-violet-500" },
  negotiation: { label: "Đàm phán", accent: "border-t-amber-500" },
  won: { label: "Chốt thành công", accent: "border-t-emerald-500" },
  lost: { label: "Thất bại", accent: "border-t-rose-500" },
};

const CHANNEL_LABELS: Record<ConversationChannel, string> = {
  facebook_messenger: "Facebook Messenger",
  zalo: "Zalo OA",
  website_chat: "Website Chat",
  email: "Email",
  phone: "Điện thoại",
  manual: "Ghi nhận thủ công",
};

const ACTIVITY_LABELS: Record<string, string> = {
  note: "Ghi chú",
  call: "Cuộc gọi",
  email: "Email",
  meeting: "Cuộc họp",
  ai_qualification: "AI Chấm điểm",
  ai_draft: "Bản nháp AI",
  handoff: "Bàn giao con người",
  stage_change: "Chuyển giai đoạn",
};

function formatVnd(value: number): string {
  return `${value.toLocaleString("vi-VN")} ₫`;
}

function tierVariant(tier: string): "destructive" | "warning" | "secondary" {
  if (tier === "HOT") return "destructive";
  if (tier === "WARM") return "warning";
  return "secondary";
}

function draftStatusLabel(status: string): string {
  switch (status) {
    case "pending_review":
      return "Chờ nhân sự duyệt (Chưa gửi)";
    case "approved_ready":
      return "Đã duyệt — Sẵn sàng gửi thủ công";
    case "logged_sent":
      return "Đã duyệt & Ghi nhận gửi thủ công";
    case "rejected":
      return "Đã từ chối bản nháp";
    default:
      return status;
  }
}

export function CrmPanel({
  workspaceId,
  canManage,
  canExecuteAi,
  initialLeads,
  initialMetrics,
  initialLeadId,
}: CrmPanelProps) {
  const [leads, setLeads] = useState<LeadRow[]>(initialLeads);
  const [metrics, setMetrics] = useState<LeadOverviewMetrics>(initialMetrics);
  const [viewMode, setViewMode] = useState<"inbox" | "kanban" | "table">("inbox");
  const [showCreateConvForm, setShowCreateConvForm] = useState(false);
  const [search, setSearch] = useState("");
  const [handoffOnly, setHandoffOnly] = useState(false);

  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(
    initialLeadId ?? initialLeads[0]?.id ?? null,
  );
  const [detail, setDetail] = useState<LeadDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<"conversations" | "activities">(
    "conversations",
  );

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [syncingFb, setSyncingFb] = useState(false);
  const [autoPollFb, setAutoPollFb] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleSyncFacebookPageAndInbox = useCallback(
    async (silent = false) => {
      if (syncingFb) return;
      setSyncingFb(true);
      if (!silent) {
        setError(null);
        setSuccess(null);
      }
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/integrations/facebook/sync`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              autoPollFb ? { autoReplyOverride: true } : {},
            ),
          },
        );
        const json = (await res.json()) as {
          data?: {
            summary?: {
              pageName: string;
              postsImported: number;
              leadsCreated: number;
              leadsUpdated: number;
              messagesImported: number;
              contactInfoFound: {
                phone: string | null;
                address: string | null;
                website: string | null;
              };
              inboxWarning: string | null;
            };
            autoRepliedCount?: number;
            skippedHandoffCount?: number;
          };
          error?: { message?: string };
        };
        if (!res.ok || !json.data?.summary) {
          if (!silent) {
            setError(
              json.error?.message ?? "Không thể đồng bộ Facebook Page & Inbox.",
            );
          }
          return;
        }
        const s = json.data.summary;
        const autoReplied = json.data.autoRepliedCount ?? 0;
        const skippedHandoff = json.data.skippedHandoffCount ?? 0;
        const contactBits = [
          s.contactInfoFound.phone ? `SĐT: ${s.contactInfoFound.phone}` : null,
          s.contactInfoFound.website ? `Web: ${s.contactInfoFound.website}` : null,
          s.contactInfoFound.address ? `Đ/c: ${s.contactInfoFound.address}` : null,
        ].filter(Boolean);
        const msg =
          `Đã đồng bộ Page "${s.pageName}": ${s.postsImported} bài cũ vào Kho tri thức` +
          (contactBits.length > 0 ? ` (${contactBits.join(" • ")})` : "") +
          `, ${s.leadsCreated} khách mới, ${s.leadsUpdated} khách cập nhật, ${s.messagesImported} tin nhắn Messenger` +
          (autoReplied > 0
            ? ` — 🤖 AI đã tự động rep ${autoReplied} khách!`
            : "") +
          (skippedHandoff > 0
            ? ` (tạm dừng ${skippedHandoff} ca cần người duyệt)`
            : "") +
          ".";
        if (!silent || s.messagesImported > 0 || autoReplied > 0) {
          setSuccess(msg);
        }
        if (!silent && s.inboxWarning) {
          setError(s.inboxWarning);
        }
        await refreshLeads();
        if (selectedLeadId) {
          await loadLeadDetail(selectedLeadId);
        }
      } catch {
        if (!silent) {
          setError("Lỗi kết nối khi đồng bộ Facebook Page & Inbox.");
        }
      } finally {
        setSyncingFb(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceId, autoPollFb, syncingFb, selectedLeadId],
  );

  useEffect(() => {
    if (!autoPollFb || !canManage) return;
    const timer = window.setInterval(() => {
      void handleSyncFacebookPageAndInbox(true);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [autoPollFb, canManage, handleSyncFacebookPageAndInbox]);

  async function handleSendApprovedMessenger(
    conversationId: string,
    messageText: string,
    draftMessageId?: string,
  ) {
    if (!detail) return;
    const actionKey = `fb-send:${draftMessageId ?? conversationId}`;
    setBusyAction(actionKey);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/leads/${detail.lead.id}/send-messenger`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId,
            messageText,
            draftMessageId,
          }),
        },
      );
      const json = (await res.json()) as {
        data?: { fbMessageId: string | null };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(
          json.error?.message ??
            "Không thể gửi tin nhắn qua Facebook Messenger.",
        );
        return;
      }
      setSuccess(
        "📨 Đã duyệt và gửi tin nhắn tư vấn trực tiếp tới Facebook Messenger của khách hàng!",
      );
      await loadLeadDetail(detail.lead.id);
    } catch {
      setError("Lỗi kết nối khi gửi tin nhắn Messenger.");
    } finally {
      setBusyAction(null);
    }
  }

  // New conversation state
  const [convChannel, setConvChannel] =
    useState<ConversationChannel>("facebook_messenger");
  const [convSubject, setConvSubject] = useState("");
  const [convFirstMsg, setConvFirstMsg] = useState("");

  // Per-conversation customer message / human reply / AI extra instruction
  const [customerInputByConv, setCustomerInputByConv] = useState<
    Record<string, string>
  >({});
  const [humanReplyByConv, setHumanReplyByConv] = useState<
    Record<string, string>
  >({});

  // Manual activity form
  const [actType, setActType] =
    useState<(typeof MANUAL_ACTIVITY_TYPES)[number]>("note");
  const [actTitle, setActTitle] = useState("");
  const [actBody, setActBody] = useState("");

  const refreshLeads = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/leads`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setLeads(json.data.leads);
        setMetrics(json.data.metrics);
      }
    } catch {
      // ignore transient refresh failure
    }
  }, [workspaceId]);

  const loadLeadDetail = useCallback(
    async (leadId: string) => {
      setDetailLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/v1/workspaces/${workspaceId}/leads/${leadId}`,
          { cache: "no-store" },
        );
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message || "Không thể tải chi tiết Lead.");
        }
        setDetail(json.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Lỗi tải chi tiết Lead.");
      } finally {
        setDetailLoading(false);
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    if (selectedLeadId) {
      void loadLeadDetail(selectedLeadId);
    } else {
      setDetail(null);
    }
  }, [selectedLeadId, loadLeadDetail]);

  async function handleStageChange(leadId: string, newStage: LeadStage) {
    setBusyAction(`stage:${leadId}`);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/leads/${leadId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage: newStage }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể chuyển giai đoạn.");
      }
      setSuccess(`Đã chuyển giai đoạn sang "${STAGE_META[newStage].label}".`);
      await refreshLeads();
      if (selectedLeadId === leadId) {
        await loadLeadDetail(leadId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi chuyển giai đoạn.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResolveLeadHandoff(leadId: string) {
    setBusyAction(`handoff:${leadId}`);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/leads/${leadId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resolveHandoff: true,
            handoffNote: "Nhân sự đã tiếp nhận xử lý trực tiếp trên CRM.",
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể xác nhận bàn giao.");
      }
      setSuccess("Đã xác nhận tiếp nhận bàn giao con người.");
      await refreshLeads();
      await loadLeadDetail(leadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi xử lý bàn giao.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateConversation(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLeadId) return;
    setBusyAction("create_conv");
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/leads/${selectedLeadId}/conversations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channel: convChannel,
            subject: convSubject,
            initialCustomerMessage: convFirstMsg || undefined,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể tạo hội thoại.");
      }
      setConvSubject("");
      setConvFirstMsg("");
      setSuccess("Đã tạo hội thoại mới.");
      await refreshLeads();
      await loadLeadDetail(selectedLeadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tạo hội thoại.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSuggestReply(
    conversationId: string,
    assistantSlug: CrmAssistantSlug,
  ) {
    if (!selectedLeadId) return;
    setBusyAction(`suggest:${conversationId}:${assistantSlug}`);
    setError(null);
    setSuccess(null);
    try {
      const customerMsg = customerInputByConv[conversationId]?.trim();
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}/suggest-reply`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            assistantSlug,
            customerMessage: customerMsg || undefined,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể tạo gợi ý AI.");
      }
      if (customerMsg) {
        setCustomerInputByConv((prev) => ({ ...prev, [conversationId]: "" }));
      }
      setSuccess(
        json.data.requiresHumanHandoff
          ? `Đã tạo bản nháp từ ${assistantSlug} (chờ duyệt) — Cảnh báo cần bàn giao con người!`
          : `Đã tạo bản nháp phản hồi từ ${assistantSlug} (chờ nhân sự phê duyệt trước khi gửi).`,
      );
      await refreshLeads();
      await loadLeadDetail(selectedLeadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi gọi AI trợ lý.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDraftDecision(
    conversationId: string,
    messageId: string,
    decision: "approve_ready" | "mark_logged_sent" | "reject",
  ) {
    if (!selectedLeadId) return;
    setBusyAction(`draft:${messageId}:${decision}`);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "review_draft",
            messageId,
            decision,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể duyệt bản nháp.");
      }
      setSuccess(
        decision === "mark_logged_sent"
          ? "Đã phê duyệt & ghi nhận gửi thủ công cho khách hàng."
          : decision === "approve_ready"
            ? "Đã phê duyệt bản nháp (sẵn sàng copy gửi khách)."
            : "Đã từ chối bản nháp AI.",
      );
      await refreshLeads();
      await loadLeadDetail(selectedLeadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi duyệt bản nháp.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResolveHandoff(conversationId: string) {
    if (!selectedLeadId) return;
    setBusyAction(`handoff:${conversationId}`);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "resolve_handoff",
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Không thể bật lại AI Auto-Rep cho hội thoại.",
        );
      }
      setSuccess("Đã mở lại hội thoại để AI tự động tiếp tục rep Messenger.");
      await refreshLeads();
      await loadLeadDetail(selectedLeadId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Lỗi mở lại hội thoại cho AI.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendHumanReply(conversationId: string) {
    if (!selectedLeadId) return;
    const body = humanReplyByConv[conversationId]?.trim();
    if (!body) return;
    setBusyAction(`reply:${conversationId}`);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "add_human_reply",
            body,
            markResolved: false,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể ghi nhận phản hồi.");
      }
      setHumanReplyByConv((prev) => ({ ...prev, [conversationId]: "" }));
      setSuccess("Đã ghi nhận phản hồi nhân sự vào lịch sử hội thoại.");
      await loadLeadDetail(selectedLeadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi ghi nhận phản hồi.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLeadId) return;
    setBusyAction("add_activity");
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/leads/${selectedLeadId}/activities`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activityType: actType,
            title: actTitle,
            body: actBody,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể lưu hoạt động.");
      }
      setActTitle("");
      setActBody("");
      setSuccess("Đã ghi nhận hoạt động chăm sóc khách hàng.");
      await loadLeadDetail(selectedLeadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi lưu hoạt động.");
    } finally {
      setBusyAction(null);
    }
  }

  async function copyDraftText(msg: ConversationMessageRow) {
    try {
      await navigator.clipboard.writeText(msg.body);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((curr) => (curr === msg.id ? null : curr)), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (handoffOnly && !l.requiresHumanHandoff) return false;
      if (q) {
        const hay = `${l.fullName} ${l.email ?? ""} ${l.phone ?? ""} ${l.company ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, search, handoffOnly]);

  const leadsByStage = useMemo(() => {
    const map: Record<LeadStage, LeadRow[]> = {
      new: [],
      contacted: [],
      qualified: [],
      proposal: [],
      negotiation: [],
      won: [],
      lost: [],
    };
    for (const lead of filteredLeads) {
      const st = (LEAD_STAGES as readonly string[]).includes(lead.stage)
        ? (lead.stage as LeadStage)
        : "new";
      map[st].push(lead);
    }
    return map;
  }, [filteredLeads]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            CRM Pipeline &amp; Trợ lý Tư vấn AI
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý tiến trình chốt đơn (Kanban &amp; Bảng), gợi ý bản nháp từ
            AI Sales Assistant / Customer Care với cổng phê duyệt &amp; bàn giao
            con người.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => setViewMode("inbox")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "inbox"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Hộp thư AI
            </button>
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => setViewMode("kanban")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "kanban"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              Kanban
            </button>
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "table"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Bảng
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={refreshLeads}>
            <RefreshCw className="h-4 w-4" />
            Làm mới
          </Button>
          {canManage && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleSyncFacebookPageAndInbox(false)}
                disabled={syncingFb}
                className="border-blue-500/40 text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40"
              >
                {syncingFb ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MessageSquare className="h-4 w-4" />
                )}
                {syncingFb
                  ? "Đang đồng bộ Facebook..."
                  : "Đồng bộ Page & Inbox FB"}
              </Button>
              <Button
                type="button"
                variant={autoPollFb ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  const next = !autoPollFb;
                  setAutoPollFb(next);
                  if (next) {
                    void handleSyncFacebookPageAndInbox(false);
                  }
                }}
                title="Tự động quét tin nhắn mới từ Page mỗi 30 giây và cho AI tự động rep ngay trên localhost"
                className={
                  autoPollFb
                    ? "bg-emerald-600 text-white hover:bg-emerald-500"
                    : "border-emerald-500/40 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300"
                }
              >
                <Bot className="h-4 w-4" />
                {autoPollFb ? "🤖 AI Tự Rep 30s: BẬT" : "🤖 Bật AI Tự Rep 30s"}
              </Button>
            </>
          )}
          <Link
            href="/leads"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Plus className="h-4 w-4" />
            Tiếp nhận Lead
          </Link>
        </div>
      </div>

      {/* Compact Metrics Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Pipeline đang mở</p>
            <p className="mt-1 text-xl font-bold">
              {formatVnd(metrics.pipelineValueVnd)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Doanh thu đã chốt (WON)</p>
            <p className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatVnd(metrics.wonValueVnd)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Bàn giao con người</p>
            <p className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400">
              {metrics.pendingHandoffs} lead
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Bản nháp AI chờ duyệt</p>
            <p className="mt-1 text-xl font-bold text-primary">
              {metrics.pendingDrafts} bản nháp
            </p>
          </CardContent>
        </Card>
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

      {/* Search Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Tìm khách hàng trong CRM..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={handoffOnly}
            onChange={(e) => setHandoffOnly(e.target.checked)}
            className="h-4 w-4 rounded border-input"
          />
          Chỉ hiển thị cần bàn giao con người
        </label>
      </div>

      {/* Inbox Split-Pane, Kanban, or Table View */}
      {filteredLeads.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Chưa có khách hàng tiềm năng nào trong CRM. Hãy bấm{" "}
            <strong>Đồng bộ Page &amp; Inbox FB</strong> ở trên hoặc tiếp nhận
            Lead mới tại mục{" "}
            <Link href="/leads" className="text-primary underline">
              Khách hàng tiềm năng
            </Link>
            .
          </CardContent>
        </Card>
      ) : (
        <div
          className={
            viewMode === "inbox"
              ? "grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]"
              : "space-y-6"
          }
        >
          {viewMode === "inbox" ? (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-3.5 py-2.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Khách hàng ({filteredLeads.length})
                </span>
                <Badge variant="secondary">{filteredLeads.length}</Badge>
              </div>
              <div className="max-h-[68vh] divide-y divide-border/60 overflow-y-auto">
                {filteredLeads.map((lead) => {
                  const isSelected = selectedLeadId === lead.id;
                  const initials = lead.fullName.trim().slice(0, 2).toUpperCase();
                  return (
                    <button
                      key={lead.id}
                      type="button"
                      suppressHydrationWarning
                      onClick={() => setSelectedLeadId(lead.id)}
                      className={`flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition-colors ${
                        isSelected
                          ? "border-l-4 border-l-primary bg-primary/10"
                          : "hover:bg-muted/50"
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          isSelected
                            ? "bg-primary text-primary-foreground"
                            : "bg-blue-500/15 text-blue-700 dark:text-blue-300"
                        }`}
                      >
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {lead.fullName}
                          </p>
                          <Badge
                            variant={tierVariant(lead.qualificationTier)}
                            className="h-4 shrink-0 px-1.5 text-[10px]"
                          >
                            {lead.score}đ
                          </Badge>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          {lead.needSummary ||
                            lead.company ||
                            "Chưa có tin nhắn gần đây"}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                          {lead.source === "facebook" && (
                            <span className="rounded bg-blue-500/15 px-1.5 py-0.5 font-medium text-blue-700 dark:text-blue-300">
                              💬 Messenger
                            </span>
                          )}
                          <span className="text-muted-foreground">
                            {STAGE_META[lead.stage as LeadStage]?.label ?? lead.stage}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          ) : viewMode === "kanban" ? (
        <div className="flex items-start gap-3.5 overflow-x-auto pb-3">
          {LEAD_STAGES.map((stage) => {
            const colLeads = leadsByStage[stage];
            const colValue = colLeads.reduce(
              (acc, item) => acc + item.estimatedValueVnd,
              0,
            );
            return (
              <div
                key={stage}
                className={`flex w-[276px] shrink-0 flex-col rounded-xl border border-border border-t-4 bg-muted/30 p-3 ${STAGE_META[stage].accent}`}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold">
                      {STAGE_META[stage].label}
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      {formatVnd(colValue)}
                    </p>
                  </div>
                  <Badge variant="secondary" className="shrink-0">
                    {colLeads.length}
                  </Badge>
                </div>

                <div className="max-h-[62vh] space-y-2.5 overflow-y-auto pr-0.5">
                  {colLeads.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      Trống
                    </div>
                  ) : (
                    colLeads.map((lead) => (
                      <div
                        key={lead.id}
                        className={`rounded-lg border bg-card p-3 shadow-xs transition-colors ${
                          selectedLeadId === lead.id
                            ? "border-primary ring-1 ring-primary"
                            : "border-border hover:border-primary/50"
                        }`}
                      >
                        <button
                          type="button"
                          suppressHydrationWarning
                          onClick={() => setSelectedLeadId(lead.id)}
                          className="w-full text-left"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="truncate text-sm font-semibold leading-snug">
                              {lead.fullName}
                            </p>
                            <Badge
                              variant={tierVariant(lead.qualificationTier)}
                              className="shrink-0"
                            >
                              {lead.score}đ
                            </Badge>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                            {lead.source === "facebook" && (
                              <span className="rounded bg-blue-500/15 px-1.5 py-0.5 font-medium text-blue-700 dark:text-blue-300">
                                💬 Messenger
                              </span>
                            )}
                            {lead.estimatedValueVnd > 0 && (
                              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                {formatVnd(lead.estimatedValueVnd)}
                              </span>
                            )}
                          </div>
                          {lead.needSummary ? (
                            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                              “{lead.needSummary}”
                            </p>
                          ) : lead.company ? (
                            <p className="mt-1 truncate text-xs text-muted-foreground">
                              {lead.company}
                            </p>
                          ) : null}
                          {lead.requiresHumanHandoff && (
                            <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3" />
                              Cần bàn giao
                            </div>
                          )}
                        </button>

                        {canManage && (
                          <div className="mt-2.5 flex items-center gap-1.5 border-t border-border pt-2">
                            <select
                              aria-label="Chuyển giai đoạn"
                              suppressHydrationWarning
                              value={lead.stage}
                              disabled={busyAction === `stage:${lead.id}`}
                              onChange={(e) =>
                                handleStageChange(
                                  lead.id,
                                  e.target.value as LeadStage,
                                )
                              }
                              className="h-7 min-w-0 flex-1 rounded border border-input bg-background px-2 text-xs"
                            >
                              {LEAD_STAGES.map((st) => (
                                <option key={st} value={st}>
                                  {STAGE_META[st].label}
                                </option>
                              ))}
                            </select>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedLeadId(lead.id);
                                setViewMode("inbox");
                              }}
                              className="h-7 shrink-0 px-2 text-[11px]"
                            >
                              Tư vấn AI
                            </Button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto pt-4">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="py-2 pr-3">Khách hàng</th>
                  <th className="py-2 pr-3">Hạng / Điểm</th>
                  <th className="py-2 pr-3">Giai đoạn</th>
                  <th className="py-2 pr-3">Giá trị dự kiến</th>
                  <th className="py-2 pr-3">Bàn giao</th>
                  <th className="py-2 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-muted/40">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium">{lead.fullName}</p>
                      <p className="text-xs text-muted-foreground">
                        {lead.company || lead.email || lead.phone || "—"}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={tierVariant(lead.qualificationTier)}>
                        {lead.qualificationTier} • {lead.score}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3">
                      {canManage ? (
                        <select
                          value={lead.stage}
                          onChange={(e) =>
                            handleStageChange(lead.id, e.target.value as LeadStage)
                          }
                          className="h-8 rounded border border-input bg-background px-2 text-xs"
                        >
                          {LEAD_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {STAGE_META[st].label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        STAGE_META[lead.stage as LeadStage]?.label ?? lead.stage
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-medium">
                      {formatVnd(lead.estimatedValueVnd)}
                    </td>
                    <td className="py-2.5 pr-3">
                      {lead.requiresHumanHandoff ? (
                        <Badge variant="warning">Cần xử lý</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">Bình thường</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedLeadId(lead.id)}
                      >
                        Mở hồ sơ &amp; AI
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Selected Lead Detail + Sales Assistant / Customer Care Workspace */}
      {selectedLeadId ? (
        <Card className="border-primary/40 min-w-0">
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>
                  {detail?.lead.fullName ?? "Đang tải hồ sơ Lead..."}
                </CardTitle>
                {detail && (
                  <>
                    <Badge variant={tierVariant(detail.lead.qualificationTier)}>
                      {detail.lead.qualificationTier} • {detail.lead.score}/100
                    </Badge>
                    <Badge variant="outline">
                      {STAGE_META[detail.lead.stage as LeadStage]?.label ??
                        detail.lead.stage}
                    </Badge>
                  </>
                )}
              </div>
              {detail && (
                <CardDescription className="mt-1">
                  {[
                    detail.lead.company,
                    detail.lead.email,
                    detail.lead.phone,
                    `Giá trị: ${formatVnd(detail.lead.estimatedValueVnd)}`,
                  ]
                    .filter(Boolean)
                    .join(" • ")}
                </CardDescription>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedLeadId(null)}
              aria-label="Đóng chi tiết"
            >
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>

          <CardContent className="space-y-5">
            {detailLoading || !detail ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tải hội thoại và lịch sử chăm sóc...
              </div>
            ) : (
              <>
                {detail.lead.requiresHumanHandoff && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5">
                    <div className="flex items-start gap-2.5 text-sm">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-semibold text-amber-800 dark:text-amber-300">
                          Cảnh báo chuyển giao con người (Human Handoff)
                        </p>
                        <p className="text-xs text-amber-700 dark:text-amber-200">
                          {detail.lead.handoffReason ||
                            "Khách hàng cần nhân sự trực tiếp xử lý."}
                        </p>
                      </div>
                    </div>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyAction === `handoff:${detail.lead.id}`}
                        onClick={() => handleResolveLeadHandoff(detail.lead.id)}
                      >
                        <UserCheck className="h-4 w-4" />
                        Xác nhận đã tiếp nhận
                      </Button>
                    )}
                  </div>
                )}

                {/* Tabs */}
                <div className="flex gap-2 border-b border-border pb-2">
                  <button
                    type="button"
                    onClick={() => setDetailTab("conversations")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                      detailTab === "conversations"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Hội thoại &amp; Gợi ý AI ({detail.conversations.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("activities")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                      detailTab === "activities"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <History className="h-3.5 w-3.5" />
                    Hoạt động &amp; Lịch sử ({detail.activities.length})
                  </button>
                </div>

                {detailTab === "conversations" ? (
                  <div className="space-y-4">
                    <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>
                        <strong>Nguyên tắc an toàn:</strong> AI Sales Assistant
                        và AI Customer Care chỉ tạo <strong>bản nháp chờ duyệt</strong>{" "}
                        — hệ thống không bao giờ tự động gửi tin nhắn thật ra
                        ngoài khi chưa có nhân sự kiểm duyệt.
                      </span>
                    </div>

                    {canManage && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          {detail.conversations.length > 0
                            ? "Đang hiển thị lịch sử hội thoại thực tế với khách hàng"
                            : "Chưa có hội thoại nào — bấm tạo mới để bắt đầu"}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowCreateConvForm((v) => !v)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {showCreateConvForm ? "Ẩn tạo hội thoại" : "Thêm hội thoại"}
                        </Button>
                      </div>
                    )}

                    {canManage && (showCreateConvForm || detail.conversations.length === 0) && (
                      <form
                        onSubmit={handleCreateConversation}
                        className="grid gap-3 rounded-lg border border-border bg-muted/20 p-3.5 md:grid-cols-3"
                      >
                        <select
                          value={convChannel}
                          onChange={(e) =>
                            setConvChannel(e.target.value as ConversationChannel)
                          }
                          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                        >
                          {CONVERSATION_CHANNELS.map((ch) => (
                            <option key={ch} value={ch}>
                              {CHANNEL_LABELS[ch]}
                            </option>
                          ))}
                        </select>
                        <Input
                          required
                          placeholder="Chủ đề hội thoại (VD: Tư vấn gói Pro)"
                          value={convSubject}
                          onChange={(e) => setConvSubject(e.target.value)}
                          className="md:col-span-2"
                        />
                        <Textarea
                          rows={2}
                          placeholder="Tin nhắn đầu tiên từ khách hàng (tùy chọn)..."
                          value={convFirstMsg}
                          onChange={(e) => setConvFirstMsg(e.target.value)}
                          className="md:col-span-2"
                        />
                        <div className="flex items-end justify-end">
                          <Button
                            type="submit"
                            size="sm"
                            disabled={busyAction === "create_conv"}
                          >
                            {busyAction === "create_conv" ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Plus className="h-4 w-4" />
                            )}
                            Tạo hội thoại
                          </Button>
                        </div>
                      </form>
                    )}

                    {detail.conversations.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        Chưa có hội thoại nào với khách hàng này.
                      </p>
                    ) : (
                      detail.conversations.map((conv) => (
                        <div
                          key={conv.id}
                          className="space-y-3 rounded-xl border border-border p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold">
                                {conv.subject}
                              </span>
                              <Badge variant="outline">
                                {CHANNEL_LABELS[conv.channel as ConversationChannel] ??
                                  conv.channel}
                              </Badge>
                              {conv.requiresHumanHandoff && (
                                <>
                                  <Badge variant="warning">Chờ con người</Badge>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[11px]"
                                    disabled={busyAction === `handoff:${conv.id}`}
                                    onClick={() =>
                                      void handleResolveHandoff(conv.id)
                                    }
                                  >
                                    {busyAction === `handoff:${conv.id}`
                                      ? "Đang mở..."
                                      : "🤖 Bật lại AI Auto-Rep"}
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Message Thread — Messenger-style Left/Right Bubbles */}
                          <div className="max-h-[420px] space-y-2.5 overflow-y-auto rounded-xl border border-border/70 bg-muted/25 p-3.5">
                            {conv.messages.map((msg) => {
                              const meta = msg.metadata as {
                                objectionHandlers?: string[];
                                nextSteps?: string[];
                                handoffReason?: string | null;
                              };
                              const isCustomer = msg.senderType === "customer";
                              const isDraft = msg.senderType === "agent_draft";
                              return (
                                <div
                                  key={msg.id}
                                  className={`flex ${isCustomer ? "justify-start" : "justify-end"}`}
                                >
                                  <div
                                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                                      isCustomer
                                        ? "rounded-tl-sm border border-border bg-background text-foreground"
                                        : isDraft
                                          ? "rounded-tr-sm border-2 border-indigo-400/60 bg-indigo-50/90 text-foreground dark:bg-indigo-950/50"
                                          : "rounded-tr-sm bg-blue-600 text-white"
                                    }`}
                                  >
                                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                      <span
                                        className={`font-semibold ${
                                          !isCustomer && !isDraft
                                            ? "text-blue-100"
                                            : isDraft
                                              ? "text-indigo-700 dark:text-indigo-300"
                                              : "text-muted-foreground"
                                        }`}
                                      >
                                        {isCustomer
                                          ? detail.lead.fullName
                                          : isDraft
                                            ? `🤖 Bản nháp AI (${msg.agentSlug ?? "assistant"})`
                                            : "Trang Daykemit / Nhân sự"}
                                      </span>
                                      {isDraft && (
                                        <Badge
                                          variant={
                                            msg.approvalStatus === "logged_sent" ||
                                            msg.approvalStatus === "approved_ready"
                                              ? "success"
                                              : msg.approvalStatus === "rejected"
                                                ? "destructive"
                                                : "warning"
                                          }
                                        >
                                          {draftStatusLabel(msg.approvalStatus)}
                                        </Badge>
                                      )}
                                    </div>
                                    <p className="whitespace-pre-wrap leading-relaxed">
                                      {msg.body}
                                    </p>

                                    {Array.isArray(meta.objectionHandlers) &&
                                      meta.objectionHandlers.length > 0 && (
                                        <div className="mt-2 rounded-lg bg-background/80 p-2 text-xs text-foreground">
                                          <p className="font-medium text-muted-foreground">
                                            Gợi ý xử lý từ chối:
                                          </p>
                                          <ul className="mt-1 list-disc pl-4">
                                            {meta.objectionHandlers.map((o, i) => (
                                              <li key={i}>{o}</li>
                                            ))}
                                          </ul>
                                        </div>
                                      )}

                                  {Array.isArray(meta.nextSteps) &&
                                    meta.nextSteps.length > 0 && (
                                      <p className="mt-1.5 text-xs text-muted-foreground">
                                        <strong>Bước tiếp theo:</strong>{" "}
                                        {meta.nextSteps.join(" • ")}
                                      </p>
                                    )}

                                  {msg.senderType === "agent_draft" && (
                                    <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => copyDraftText(msg)}
                                      >
                                        {copiedId === msg.id ? (
                                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                                        ) : (
                                          <ClipboardCopy className="h-3.5 w-3.5" />
                                        )}
                                        {copiedId === msg.id
                                          ? "Đã copy"
                                          : "Copy nội dung"}
                                      </Button>
                                      {canManage &&
                                        (msg.approvalStatus === "pending_review" ||
                                          msg.approvalStatus === "approved_ready") && (
                                          <>
                                            {msg.approvalStatus === "pending_review" && (
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={
                                                  busyAction ===
                                                  `draft:${msg.id}:approve_ready`
                                                }
                                                onClick={() =>
                                                  handleDraftDecision(
                                                    conv.id,
                                                    msg.id,
                                                    "approve_ready",
                                                  )
                                                }
                                              >
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                                Duyệt bản nháp
                                              </Button>
                                            )}
                                            <Button
                                              size="sm"
                                              disabled={
                                                busyAction ===
                                                `draft:${msg.id}:mark_logged_sent`
                                              }
                                              onClick={() =>
                                                handleDraftDecision(
                                                  conv.id,
                                                  msg.id,
                                                  "mark_logged_sent",
                                                )
                                              }
                                            >
                                              <Send className="h-3.5 w-3.5" />
                                              Ghi nhận đã gửi thủ công
                                            </Button>
                                            {conv.channel === "facebook_messenger" &&
                                              (detail.lead.tags ?? []).some((t) =>
                                                t.startsWith("fb_psid:"),
                                              ) && (
                                                <Button
                                                  size="sm"
                                                  disabled={
                                                    busyAction ===
                                                    `fb-send:${msg.id}`
                                                  }
                                                  onClick={() =>
                                                    void handleSendApprovedMessenger(
                                                      conv.id,
                                                      msg.body,
                                                      msg.id,
                                                    )
                                                  }
                                                  className="bg-blue-600 text-white hover:bg-blue-500"
                                                >
                                                  {busyAction ===
                                                  `fb-send:${msg.id}` ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                  ) : (
                                                    <Send className="h-3.5 w-3.5" />
                                                  )}
                                                  Duyệt &amp; Gửi Messenger
                                                </Button>
                                              )}
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              disabled={
                                                busyAction ===
                                                `draft:${msg.id}:reject`
                                              }
                                              onClick={() =>
                                                handleDraftDecision(
                                                  conv.id,
                                                  msg.id,
                                                  "reject",
                                                )
                                              }
                                            >
                                              <XCircle className="h-3.5 w-3.5 text-destructive" />
                                              Từ chối
                                            </Button>
                                          </>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* AI Draft Trigger & Manual Human Reply */}
                          {canManage && (
                            <div className="space-y-2.5 border-t border-border pt-3">
                              {canExecuteAi && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <Input
                                    className="min-w-[200px] flex-1"
                                    placeholder="Nhập tin nhắn mới từ khách hàng (tùy chọn) để AI soạn gợi ý..."
                                    value={customerInputByConv[conv.id] ?? ""}
                                    onChange={(e) =>
                                      setCustomerInputByConv((prev) => ({
                                        ...prev,
                                        [conv.id]: e.target.value,
                                      }))
                                    }
                                  />
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={
                                      busyAction ===
                                      `suggest:${conv.id}:sales-assistant`
                                    }
                                    onClick={() =>
                                      handleSuggestReply(
                                        conv.id,
                                        "sales-assistant",
                                      )
                                    }
                                  >
                                    {busyAction ===
                                    `suggest:${conv.id}:sales-assistant` ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Sparkles className="h-3.5 w-3.5 text-primary" />
                                    )}
                                    Gợi ý Sales AI
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={
                                      busyAction ===
                                      `suggest:${conv.id}:customer-care`
                                    }
                                    onClick={() =>
                                      handleSuggestReply(
                                        conv.id,
                                        "customer-care",
                                      )
                                    }
                                  >
                                    {busyAction ===
                                    `suggest:${conv.id}:customer-care` ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Bot className="h-3.5 w-3.5 text-primary" />
                                    )}
                                    Gợi ý CSKH AI
                                  </Button>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-2">
                                <Input
                                  className="min-w-[200px] flex-1"
                                  placeholder="Ghi nhận phản hồi thủ công của nhân sự..."
                                  value={humanReplyByConv[conv.id] ?? ""}
                                  onChange={(e) =>
                                    setHumanReplyByConv((prev) => ({
                                      ...prev,
                                      [conv.id]: e.target.value,
                                    }))
                                  }
                                />
                                <Button
                                  size="sm"
                                  disabled={
                                    busyAction === `reply:${conv.id}` ||
                                    !(humanReplyByConv[conv.id]?.trim())
                                  }
                                  onClick={() => handleSendHumanReply(conv.id)}
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  Lưu phản hồi nhân sự
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {canManage && (
                      <form
                        onSubmit={handleAddActivity}
                        className="grid gap-3 rounded-lg border border-border p-3.5 md:grid-cols-3"
                      >
                        <select
                          value={actType}
                          onChange={(e) =>
                            setActType(
                              e.target.value as (typeof MANUAL_ACTIVITY_TYPES)[number],
                            )
                          }
                          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                        >
                          {MANUAL_ACTIVITY_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {ACTIVITY_LABELS[t]}
                            </option>
                          ))}
                        </select>
                        <Input
                          required
                          placeholder="Tiêu đề hoạt động (VD: Gọi điện xác nhận ngân sách)"
                          value={actTitle}
                          onChange={(e) => setActTitle(e.target.value)}
                          className="md:col-span-2"
                        />
                        <Textarea
                          rows={2}
                          placeholder="Nội dung chi tiết..."
                          value={actBody}
                          onChange={(e) => setActBody(e.target.value)}
                          className="md:col-span-2"
                        />
                        <div className="flex items-end justify-end">
                          <Button
                            type="submit"
                            size="sm"
                            disabled={busyAction === "add_activity"}
                          >
                            Lưu hoạt động
                          </Button>
                        </div>
                      </form>
                    )}

                    <div className="grid gap-4 lg:grid-cols-2">
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                          Nhật ký hoạt động ({detail.activities.length})
                        </h3>
                        <ul className="space-y-2">
                          {detail.activities.map((a) => (
                            <li
                              key={a.id}
                              className="rounded-lg border border-border p-3 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-foreground">
                                  {a.title}
                                </span>
                                <Badge variant="secondary">
                                  {ACTIVITY_LABELS[a.activityType] ??
                                    a.activityType}
                                </Badge>
                              </div>
                              {a.body && (
                                <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                                  {a.body}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                          Lịch sử giai đoạn ({detail.statusHistory.length})
                        </h3>
                        <ul className="space-y-2">
                          {detail.statusHistory.map((h) => (
                            <li
                              key={h.id}
                              className="rounded-lg border border-border p-3 text-xs"
                            >
                              <p className="font-semibold">
                                {h.fromStage
                                  ? `${STAGE_META[h.fromStage as LeadStage]?.label ?? h.fromStage} → `
                                  : "Khởi tạo → "}
                                {STAGE_META[h.toStage as LeadStage]?.label ??
                                  h.toStage}
                              </p>
                              {h.reason && (
                                <p className="mt-0.5 text-muted-foreground">
                                  {h.reason}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      ) : viewMode === "inbox" ? (
        <Card>
          <CardContent className="py-16 text-center text-sm text-muted-foreground">
            Chọn 1 khách hàng ở cột bên trái để xem lịch sử chat và nhờ AI tư
            vấn ngay.
          </CardContent>
        </Card>
      ) : null}
        </div>
      )}
    </div>
  );
}
