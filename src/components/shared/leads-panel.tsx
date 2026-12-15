"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Kanban,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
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
import type { LeadOverviewMetrics, LeadRow } from "@/modules/crm/repository";
import {
  LEAD_SOURCES,
  LEAD_STAGES,
  QUALIFICATION_TIERS,
  type LeadSource,
  type LeadStage,
  type QualificationTier,
} from "@/modules/crm/schemas";

interface LeadsPanelProps {
  workspaceId: string;
  canManage: boolean;
  canExecuteAi: boolean;
  initialLeads: LeadRow[];
  initialMetrics: LeadOverviewMetrics;
}

const STAGE_LABELS: Record<LeadStage, string> = {
  new: "Mới tiếp nhận",
  contacted: "Đã liên hệ",
  qualified: "Đủ điều kiện",
  proposal: "Gửi đề xuất",
  negotiation: "Đàm phán",
  won: "Chốt thành công",
  lost: "Thất bại",
};

const SOURCE_LABELS: Record<LeadSource, string> = {
  facebook: "Facebook",
  tiktok: "TikTok",
  website: "Website",
  landing_page: "Landing Page",
  referral: "Giới thiệu",
  manual: "Nhập thủ công",
  n8n_webhook: "n8n Webhook",
};

function tierBadgeVariant(tier: string): "success" | "warning" | "secondary" | "destructive" {
  switch (tier) {
    case "HOT":
      return "destructive";
    case "WARM":
      return "warning";
    case "COLD":
      return "secondary";
    default:
      return "secondary";
  }
}

function formatVnd(value: number): string {
  return `${value.toLocaleString("vi-VN")} ₫`;
}

export function LeadsPanel({
  workspaceId,
  canManage,
  canExecuteAi,
  initialLeads,
  initialMetrics,
}: LeadsPanelProps) {
  const [leads, setLeads] = useState<LeadRow[]>(initialLeads);
  const [metrics, setMetrics] = useState<LeadOverviewMetrics>(initialMetrics);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [qualifyingId, setQualifyingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [handoffOnly, setHandoffOnly] = useState(false);

  // Create form
  const [showForm, setShowForm] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [source, setSource] = useState<LeadSource>("facebook");
  const [estimatedValueVnd, setEstimatedValueVnd] = useState("15000000");
  const [budgetRange, setBudgetRange] = useState("");
  const [timeline, setTimeline] = useState("");
  const [needSummary, setNeedSummary] = useState("");

  async function refreshLeads() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/leads`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể tải danh sách khách hàng tiềm năng.");
      }
      setLeads(json.data.leads);
      setMetrics(json.data.metrics);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải dữ liệu.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          company,
          source,
          estimatedValueVnd: Number(estimatedValueVnd) || 0,
          budgetRange,
          timeline,
          needSummary,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể tạo khách hàng tiềm năng.");
      }
      setFullName("");
      setEmail("");
      setPhone("");
      setCompany("");
      setBudgetRange("");
      setTimeline("");
      setNeedSummary("");
      setShowForm(false);
      setSuccess(
        `Đã tiếp nhận "${json.data.lead.fullName}" — Điểm sơ bộ ${json.data.lead.score}/100 (${json.data.lead.qualificationTier}).`,
      );
      await refreshLeads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi khi tạo lead.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQualify(leadId: string, useAi: boolean) {
    setQualifyingId(leadId);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/leads/${leadId}/qualify`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ useAi }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể chấm điểm khách hàng.");
      }
      setSuccess(
        `${useAi ? "AI Lead Generation" : "Quy tắc BANT"} đã chấm điểm: ${json.data.lead.score}/100 (${json.data.lead.qualificationTier}). ${json.data.decisionSummary}`,
      );
      await refreshLeads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi chấm điểm lead.");
    } finally {
      setQualifyingId(null);
    }
  }

  async function handleDelete(leadId: string) {
    setDeletingId(leadId);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/leads/${leadId}`,
        { method: "DELETE" },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Không thể xóa lead.");
      }
      setConfirmDeleteId(null);
      setSuccess("Đã xóa khách hàng tiềm năng khỏi workspace.");
      await refreshLeads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi khi xóa.");
    } finally {
      setDeletingId(null);
    }
  }

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (stageFilter !== "all" && l.stage !== stageFilter) return false;
      if (tierFilter !== "all" && l.qualificationTier !== tierFilter) return false;
      if (handoffOnly && !l.requiresHumanHandoff) return false;
      if (q) {
        const hay = `${l.fullName} ${l.email ?? ""} ${l.phone ?? ""} ${l.company ?? ""} ${l.needSummary ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, search, stageFilter, tierFilter, handoffOnly]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Khách hàng tiềm năng (Leads)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tiếp nhận đa kênh, chống trùng lặp SĐT/Email, chấm điểm BANT kết hợp
            AI Lead Generation và cảnh báo bàn giao con người.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={refreshLeads}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Làm mới
          </Button>
          <Link
            href="/crm"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium hover:bg-muted transition-colors"
          >
            <Kanban className="h-4 w-4" />
            Mở CRM Pipeline
          </Link>
          {canManage && (
            <Button size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              {showForm ? "Đóng biểu mẫu" : "Tiếp nhận Lead mới"}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tổng Lead</CardDescription>
            <CardTitle className="text-2xl">{metrics.totalLeads}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Đã chốt thành công: {metrics.wonLeads}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Lead HOT (&ge;75 điểm)</CardDescription>
            <CardTitle className="text-2xl text-red-600 dark:text-red-400">
              {metrics.hotLeads}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Ưu tiên tư vấn ngay
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Chờ bàn giao con người</CardDescription>
            <CardTitle className="text-2xl text-amber-600 dark:text-amber-400">
              {metrics.pendingHandoffs}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Bản nháp AI chờ duyệt: {metrics.pendingDrafts}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Giá trị Pipeline đang mở</CardDescription>
            <CardTitle className="text-2xl">
              {formatVnd(metrics.pipelineValueVnd)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Đã chốt: {formatVnd(metrics.wonValueVnd)}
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

      {/* Create Lead Form */}
      {showForm && canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserPlus className="h-4 w-4 text-primary" />
              Tiếp nhận Khách hàng tiềm năng mới
            </CardTitle>
            <CardDescription>
              Hệ thống tự động chuẩn hóa SĐT/Email chống trùng lặp và chấm điểm
              BANT sơ bộ ngay khi lưu.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateLead} className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Họ và tên *</label>
                <Input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nguyễn Minh Anh"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Công ty / Tổ chức</label>
                <Input
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Công ty TNHH ABC"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Email</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="minhanh@company.vn"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Số điện thoại</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0912345678"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Nguồn tiếp nhận</label>
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value as LeadSource)}
                  className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {LEAD_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {SOURCE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">
                  Giá trị dự kiến (VND)
                </label>
                <Input
                  type="number"
                  min={0}
                  step={1000000}
                  value={estimatedValueVnd}
                  onChange={(e) => setEstimatedValueVnd(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Mức ngân sách</label>
                <Input
                  value={budgetRange}
                  onChange={(e) => setBudgetRange(e.target.value)}
                  placeholder="20 - 50 triệu / quý"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Thời gian dự kiến</label>
                <Input
                  value={timeline}
                  onChange={(e) => setTimeline(e.target.value)}
                  placeholder="Triển khai trong tháng này"
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-medium">
                  Mô tả nhu cầu / Tin nhắn đầu tiên
                </label>
                <Textarea
                  rows={3}
                  value={needSummary}
                  onChange={(e) => setNeedSummary(e.target.value)}
                  placeholder="Khách hàng quan tâm báo giá gói tự động hóa marketing đa kênh..."
                />
              </div>
              <div className="flex justify-end gap-2 md:col-span-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowForm(false)}
                >
                  Hủy
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Lưu Lead mới
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-6">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Tìm theo tên, email, SĐT, công ty, nhu cầu..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            suppressHydrationWarning
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="all">Tất cả hạng</option>
            {QUALIFICATION_TIERS.map((t: QualificationTier) => (
              <option key={t} value={t}>
                Hạng {t}
              </option>
            ))}
          </select>
          <select
            suppressHydrationWarning
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="all">Tất cả giai đoạn</option>
            {LEAD_STAGES.map((st) => (
              <option key={st} value={st}>
                {STAGE_LABELS[st]}
              </option>
            ))}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={handoffOnly}
              onChange={(e) => setHandoffOnly(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            Chỉ cần bàn giao con người
          </label>
        </CardContent>
      </Card>

      {/* Leads List */}
      {filteredLeads.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <UserPlus className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">
              Chưa có khách hàng tiềm năng nào khớp bộ lọc.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Hãy bấm &ldquo;Tiếp nhận Lead mới&rdquo; hoặc kết nối webhook từ n8n/landing page.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {filteredLeads.map((lead) => (
            <Card key={lead.id}>
              <CardContent className="flex flex-col gap-4 pt-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/crm?leadId=${lead.id}`}
                      className="text-base font-semibold hover:text-primary hover:underline"
                    >
                      {lead.fullName}
                    </Link>
                    <Badge variant={tierBadgeVariant(lead.qualificationTier)}>
                      {lead.qualificationTier} • {lead.score}/100
                    </Badge>
                    <Badge variant="outline">
                      {STAGE_LABELS[lead.stage as LeadStage] ?? lead.stage}
                    </Badge>
                    <Badge variant="secondary">
                      {SOURCE_LABELS[lead.source as LeadSource] ?? lead.source}
                    </Badge>
                    {lead.requiresHumanHandoff && (
                      <Badge variant="warning" className="gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        Cần bàn giao con người
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {lead.company && <span>Công ty: {lead.company}</span>}
                    {lead.email && <span>Email: {lead.email}</span>}
                    {lead.phone && <span>SĐT: {lead.phone}</span>}
                    <span className="font-medium text-foreground">
                      Giá trị: {formatVnd(lead.estimatedValueVnd)}
                    </span>
                  </div>
                  {lead.needSummary && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">
                      {lead.needSummary}
                    </p>
                  )}
                  {lead.requiresHumanHandoff && lead.handoffReason && (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Lý do bàn giao: {lead.handoffReason}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canManage && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={qualifyingId === lead.id}
                      onClick={() => handleQualify(lead.id, canExecuteAi)}
                    >
                      {qualifyingId === lead.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : canExecuteAi ? (
                        <Sparkles className="h-4 w-4 text-primary" />
                      ) : (
                        <Bot className="h-4 w-4" />
                      )}
                      {canExecuteAi ? "AI Chấm điểm" : "Chấm điểm BANT"}
                    </Button>
                  )}
                  <Link
                    href={`/crm?leadId=${lead.id}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                  >
                    <Kanban className="h-3.5 w-3.5" />
                    Chi tiết &amp; Tư vấn
                  </Link>
                  {canManage &&
                    (confirmDeleteId === lead.id ? (
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={deletingId === lead.id}
                          onClick={() => handleDelete(lead.id)}
                        >
                          {deletingId === lead.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            "Xác nhận xóa"
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Hủy
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmDeleteId(lead.id)}
                        aria-label="Xóa lead"
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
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
