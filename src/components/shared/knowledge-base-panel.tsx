"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  BookOpen,
  FileText,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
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
import { Input, Label } from "@/components/ui/input";
import { formatDateTime } from "@/lib/utils";

interface KnowledgeBaseItem {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  documentCount: number;
}

interface KnowledgeDocItem {
  id: string;
  knowledgeBaseId: string;
  knowledgeBaseName: string;
  title: string;
  sourceType: string;
  content: string;
  version: number;
  tags: string[];
  status: string;
  chunkCount: number;
  updatedAt: string;
}

interface SearchHitView {
  chunkId: string;
  documentTitle: string;
  documentVersion: number;
  knowledgeBaseName: string;
  content: string;
  score: number;
}

interface ApiErrorPayload {
  message?: string;
  details?: Array<{ field?: string; message: string }>;
}

function formatApiError(err?: ApiErrorPayload, fallback = "Thao tác thất bại."): string {
  if (!err) return fallback;
  if (err.details && err.details.length > 0) {
    return `${err.message ?? fallback} (${err.details.map((d) => d.message).join("; ")})`;
  }
  return err.message ?? fallback;
}

interface KnowledgeBasePanelProps {
  workspaceId: string;
  timezone: string;
  canManage: boolean;
  knowledgeBases: KnowledgeBaseItem[];
  documents: KnowledgeDocItem[];
}

export function KnowledgeBasePanel({
  workspaceId,
  timezone,
  canManage,
  knowledgeBases: initialKnowledgeBases,
  documents: initialDocuments,
}: KnowledgeBasePanelProps) {
  const router = useRouter();

  const [kbList, setKbList] = React.useState(initialKnowledgeBases);
  const [docList, setDocList] = React.useState(initialDocuments);

  React.useEffect(() => {
    setKbList(initialKnowledgeBases);
  }, [initialKnowledgeBases]);

  React.useEffect(() => {
    setDocList(initialDocuments);
  }, [initialDocuments]);

  // Filter by KB
  const [selectedKbFilter, setSelectedKbFilter] = React.useState<string>("ALL");

  // Create KB form
  const [kbName, setKbName] = React.useState("");
  const [kbCategory, setKbCategory] = React.useState("company");
  const [kbDesc, setKbDesc] = React.useState("");
  const [creatingKb, setCreatingKb] = React.useState(false);

  // Create Document form
  const [docKbId, setDocKbId] = React.useState(initialKnowledgeBases[0]?.id ?? "");
  const [docTitle, setDocTitle] = React.useState("");
  const [docSourceType, setDocSourceType] = React.useState("manual");
  const [docTags, setDocTags] = React.useState("");
  const [docContent, setDocContent] = React.useState("");
  const [creatingDoc, setCreatingDoc] = React.useState(false);

  // Edit / View Document state (H4: enables versioning v1->v2 & full-text viewing)
  const [editingDoc, setEditingDoc] = React.useState<KnowledgeDocItem | null>(
    null,
  );
  const [editTitle, setEditTitle] = React.useState("");
  const [editContent, setEditContent] = React.useState("");
  const [editTags, setEditTags] = React.useState("");
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [busyDocId, setBusyDocId] = React.useState<string | null>(null);

  // Live Knowledge Search
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searching, setSearching] = React.useState(false);
  const [searchHits, setSearchHits] = React.useState<SearchHitView[] | null>(
    null,
  );

  // ERP JSON Importer state
  const [showErpImport, setShowErpImport] = React.useState(false);
  const [erpSourceLabel, setErpSourceLabel] = React.useState("ERP Nhà Đất Bán");
  const [erpRawJson, setErpRawJson] = React.useState("");
  const [importingErp, setImportingErp] = React.useState(false);

  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  React.useEffect(() => {
    if (!docKbId && kbList[0]?.id) {
      setDocKbId(kbList[0].id);
    }
  }, [docKbId, kbList]);

  const filteredDocuments = React.useMemo(
    () =>
      selectedKbFilter === "ALL"
        ? docList
        : docList.filter((d) => d.knowledgeBaseId === selectedKbFilter),
    [docList, selectedKbFilter],
  );

  const kbActiveDocCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of docList) {
      if (d.status === "active") {
        counts.set(d.knowledgeBaseId, (counts.get(d.knowledgeBaseId) ?? 0) + 1);
      }
    }
    return counts;
  }, [docList]);

  function openEditDocument(doc: KnowledgeDocItem) {
    setEditingDoc(doc);
    setEditTitle(doc.title);
    setEditContent(doc.content);
    setEditTags(doc.tags.join(", "));
    setFeedback(null);
  }

  async function handleCreateKb(e: React.FormEvent) {
    e.preventDefault();
    setCreatingKb(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/knowledge-bases`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: kbName,
            category: kbCategory,
            description: kbDesc,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { knowledgeBase: KnowledgeBaseItem };
        error?: ApiErrorPayload;
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: formatApiError(json.error, "Không thể tạo Kho tri thức."),
        });
        return;
      }
      setKbName("");
      setKbDesc("");
      if (json.data?.knowledgeBase?.id) {
        setKbList((prev) => [
          { ...json.data!.knowledgeBase, documentCount: 0 },
          ...prev,
        ]);
        setDocKbId(json.data.knowledgeBase.id);
      }
      setFeedback({ type: "success", text: "Đã tạo Kho tri thức mới." });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setCreatingKb(false);
    }
  }

  async function handleCreateDocument(e: React.FormEvent) {
    e.preventDefault();
    setCreatingDoc(true);
    setFeedback(null);
    try {
      const tags = docTags
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/knowledge-documents`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            knowledgeBaseId: docKbId,
            title: docTitle,
            sourceType: docSourceType,
            content: docContent,
            tags,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { chunkCount: number };
        error?: ApiErrorPayload;
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: formatApiError(json.error, "Không thể lưu tài liệu tri thức."),
        });
        return;
      }
      setDocTitle("");
      setDocContent("");
      setDocTags("");
      setSearchHits(null);
      setFeedback({
        type: "success",
        text: `Đã lưu tài liệu và tự động phân tách thành ${json.data?.chunkCount ?? 0} chunks phục vụ AI Agent.`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setCreatingDoc(false);
    }
  }

  async function handleSaveEditDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDoc) return;
    setSavingEdit(true);
    setFeedback(null);
    try {
      const tags = editTags
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/knowledge-documents/${editingDoc.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: editTitle,
            content: editContent,
            tags,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { document: { version: number } };
        error?: ApiErrorPayload;
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: formatApiError(json.error, "Không thể cập nhật tài liệu."),
        });
        return;
      }
      setEditingDoc(null);
      setSearchHits(null);
      setFeedback({
        type: "success",
        text: `Đã cập nhật tài liệu lên phiên bản v${json.data?.document.version ?? ""} và phân đoạn lại chunks.`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleToggleArchiveDocument(doc: KnowledgeDocItem) {
    setBusyDocId(doc.id);
    setFeedback(null);
    const nextStatus = doc.status === "active" ? "archived" : "active";
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/knowledge-documents/${doc.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: "Không thể thay đổi trạng thái tài liệu.",
        });
        return;
      }
      setDocList((prev) =>
        prev.map((d) => (d.id === doc.id ? { ...d, status: nextStatus } : d)),
      );
      setSearchHits(null);
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleDeleteDocument(docId: string, title: string) {
    if (!window.confirm(`Xác nhận xóa tài liệu "${title}" và toàn bộ chunks?`)) {
      return;
    }
    setBusyDocId(docId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/knowledge-documents/${docId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        setFeedback({ type: "error", text: "Không thể xóa tài liệu." });
        return;
      }
      setDocList((prev) => prev.filter((d) => d.id !== docId));
      if (editingDoc?.id === docId) setEditingDoc(null);
      setSearchHits(null);
      setFeedback({ type: "success", text: `Đã xóa tài liệu "${title}".` });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/knowledge/search`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: searchQuery.trim(),
            ...(selectedKbFilter !== "ALL"
              ? { knowledgeBaseIds: [selectedKbFilter] }
              : {}),
            limit: 6,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { hits: SearchHitView[] };
        error?: ApiErrorPayload;
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: formatApiError(json.error, "Tìm kiếm thất bại."),
        });
        return;
      }
      setSearchHits(json.data?.hits ?? []);
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối khi tìm kiếm." });
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Kho Tri Thức Doanh Nghiệp (Knowledge Base)
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Quản lý tài liệu nội bộ, FAQ, bảng giá, chính sách và lịch sử chiến
          dịch có quản lý phiên bản (versioning). Chỉ các Kho tri thức được gán
          trực tiếp cho Agent mới được truy xuất.
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Knowledge Search Verification */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-primary" />
              <CardTitle className="text-base">
                Kiểm thử Truy xuất Tri thức (Agent Retrieval Preview)
              </CardTitle>
            </div>
            {canManage && (
              <Button
                type="button"
                size="sm"
                variant={showErpImport ? "secondary" : "outline"}
                onClick={() => setShowErpImport((v) => !v)}
              >
                <Plus className="h-3.5 w-3.5" />
                Import JSON Tài liệu / Sản phẩm
              </Button>
            )}
          </div>
          <CardDescription>
            Thử truy vấn như cách AI Agent tìm tài liệu trong workspace (hỗ trợ
            tiếng Việt có dấu & không dấu, lọc theo Kho tri thức đang chọn).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
            <Input
              className="min-w-[220px] flex-1"
              placeholder="Ví dụ: chính sách hoàn tiền, bảng giá gói SME, giọng văn thương hiệu..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <Button type="submit" disabled={searching}>
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Tìm kiếm
            </Button>
          </form>

          {showErpImport && canManage && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3 dark:border-indigo-900/60 dark:bg-indigo-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                    📦 Nạp giỏ hàng JSON từ ERP (`search/?format=json...`)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Dán nội dung JSON từ tab Response của ERP hoặc chọn file <code>.json</code>. Hệ thống tự tách tên, giá bán, mô tả, thông số và ảnh để AI tra cứu khi tạo nội dung.
                  </p>
                </div>
                <label className="cursor-pointer rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted">
                  Chọn file .json
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const txt = await file.text();
                      setErpRawJson(txt);
                    }}
                  />
                </label>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label className="text-xs">Nhãn nguồn dữ liệu</Label>
                  <Input
                    value={erpSourceLabel}
                    onChange={(e) => setErpSourceLabel(e.target.value)}
                    placeholder="Danh mục Sản phẩm / Tài liệu"
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs">Nội dung JSON danh sách sản phẩm / tài liệu</Label>
                <textarea
                  rows={5}
                  value={erpRawJson}
                  onChange={(e) => setErpRawJson(e.target.value)}
                  placeholder='Dán JSON dạng {"data": [...]} hoặc [...] từ ERP...'
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={importingErp || !erpRawJson.trim()}
                  onClick={async () => {
                    setImportingErp(true);
                    setFeedback(null);
                    try {
                      const res = await fetch(
                        `/api/v1/workspaces/${workspaceId}/knowledge/import-erp-json`,
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            rawJson: erpRawJson,
                            sourceLabel: erpSourceLabel,
                          }),
                        },
                      );
                      const json = (await res.json().catch(() => null)) as {
                        data?: {
                          recordsCount?: number;
                          documentsUpserted?: number;
                          createdCount?: number;
                          updatedCount?: number;
                          skippedCount?: number;
                          knowledgeBaseName?: string;
                        };
                        error?: ApiErrorPayload;
                      } | null;
                      if (!res.ok) {
                        setFeedback({
                          type: "error",
                          text: json?.error?.message ?? "Import JSON ERP thất bại.",
                        });
                        return;
                      }
                      setFeedback({
                        type: "success",
                        text: `Đã xử lý ${json?.data?.recordsCount ?? 0} sản phẩm vào "${json?.data?.knowledgeBaseName ?? "Kho ERP"}" (Thêm mới: ${json?.data?.createdCount ?? 0} • Cập nhật thay thế: ${json?.data?.updatedCount ?? 0} • Giữ nguyên: ${json?.data?.skippedCount ?? 0}).`,
                      });
                      setErpRawJson("");
                      setShowErpImport(false);
                      router.refresh();
                    } catch {
                      setFeedback({
                        type: "error",
                        text: "Lỗi kết nối khi import JSON ERP.",
                      });
                    } finally {
                      setImportingErp(false);
                    }
                  }}
                >
                  {importingErp ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Nạp vào Kho tri thức
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowErpImport(false)}
                >
                  Đóng
                </Button>
              </div>
            </div>
          )}

          {searchHits !== null && (
            <div className="space-y-2">
              {searchHits.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Không tìm thấy đoạn tri thức nào khớp truy vấn.
                </p>
              ) : (
                searchHits.map((hit) => (
                  <div
                    key={hit.chunkId}
                    className="rounded-lg border border-border bg-muted/30 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {hit.documentTitle} (v{hit.documentVersion}) —{" "}
                        {hit.knowledgeBaseName}
                      </span>
                      <Badge variant="success">Độ khớp {hit.score}/100</Badge>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-muted-foreground">
                      {hit.content}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Knowledge Bases */}
        <div className="space-y-4 lg:col-span-4">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">
                  Danh mục Kho tri thức ({kbList.length})
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {canManage && (
                <form
                  onSubmit={handleCreateKb}
                  className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3"
                >
                  <Input
                    placeholder="Tên kho (vd: FAQ & Chính sách CSKH)"
                    value={kbName}
                    onChange={(e) => setKbName(e.target.value)}
                    required
                  />
                  <select
                    suppressHydrationWarning
                    value={kbCategory}
                    onChange={(e) => setKbCategory(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                  >
                    <option value="company">Thông tin doanh nghiệp</option>
                    <option value="products">Sản phẩm & Bảng giá</option>
                    <option value="brand_voice">Brand Guidelines</option>
                    <option value="faq">Câu hỏi thường gặp (FAQ)</option>
                    <option value="policies">Chính sách bán hàng / CSKH</option>
                    <option value="campaigns">Lịch sử chiến dịch</option>
                    <option value="internal">Tài liệu nội bộ</option>
                  </select>
                  <Input
                    placeholder="Mô tả ngắn..."
                    value={kbDesc}
                    onChange={(e) => setKbDesc(e.target.value)}
                  />
                  <Button type="submit" size="sm" disabled={creatingKb}>
                    {creatingKb ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    Tạo Kho tri thức
                  </Button>
                </form>
              )}

              <div className="space-y-1">
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setSelectedKbFilter("ALL")}
                  className={`flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                    selectedKbFilter === "ALL"
                      ? "bg-accent font-medium text-accent-foreground"
                      : "hover:bg-muted"
                  }`}
                >
                  <span>Tất cả Kho tri thức</span>
                  <Badge variant="outline">{docList.length}</Badge>
                </button>

                {kbList.map((kb) => (
                  <button
                    key={kb.id}
                    type="button"
                    suppressHydrationWarning
                    onClick={() => setSelectedKbFilter(kb.id)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                      selectedKbFilter === kb.id
                        ? "bg-accent font-medium text-accent-foreground"
                        : "hover:bg-muted"
                    }`}
                  >
                    <span className="truncate">
                      {kb.name}{" "}
                      <span className="text-[11px] text-muted-foreground">
                        ({kb.category})
                      </span>
                    </span>
                    <Badge variant="outline">
                      {kbActiveDocCounts.get(kb.id) ?? kb.documentCount}
                    </Badge>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Edit Modal/Card + Create + Documents List */}
        <div className="space-y-4 lg:col-span-8">
          {editingDoc && (
            <Card className="border-primary/40">
              <CardHeader>
                <CardTitle className="text-base">
                  {canManage
                    ? `Chỉnh sửa tài liệu (Hiện tại: v${editingDoc.version} -> v${editingDoc.version + 1})`
                    : `Xem chi tiết tài liệu (v${editingDoc.version})`}
                </CardTitle>
                <CardDescription>
                  Kho: {editingDoc.knowledgeBaseName} • Cập nhật nội dung sẽ tự
                  động tăng phiên bản và phân đoạn lại chunks.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveEditDocument} className="space-y-3">
                  <div className="space-y-1">
                    <Label>Tiêu đề</Label>
                    <Input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      disabled={!canManage}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Tags (dấu phẩy)</Label>
                    <Input
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      disabled={!canManage}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Nội dung đầy đủ</Label>
                    <textarea
                      rows={8}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      disabled={!canManage}
                      className="w-full rounded-lg border border-border bg-background p-3 text-sm"
                      required
                    />
                  </div>
                  <div className="flex gap-2">
                    {canManage && (
                      <Button type="submit" disabled={savingEdit}>
                        {savingEdit && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        Lưu phiên bản mới (v{editingDoc.version + 1})
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setEditingDoc(null)}
                    >
                      Đóng
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {canManage && kbList.length > 0 && !editingDoc && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Thêm Tài liệu Tri thức mới
                </CardTitle>
                <CardDescription>
                  Hệ thống tự động chia nhỏ thành các chunks tối ưu ngữ cảnh khi
                  lưu.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateDocument} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label>Kho tri thức</Label>
                      <select
                        suppressHydrationWarning
                        value={docKbId}
                        onChange={(e) => setDocKbId(e.target.value)}
                        className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                        required
                      >
                        {kbList.map((kb) => (
                          <option key={kb.id} value={kb.id}>
                            {kb.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label>Loại tài liệu</Label>
                      <select
                        suppressHydrationWarning
                        value={docSourceType}
                        onChange={(e) => setDocSourceType(e.target.value)}
                        className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                      >
                        <option value="manual">Tài liệu nhập tay</option>
                        <option value="faq">FAQ Khách hàng</option>
                        <option value="policy">Chính sách</option>
                        <option value="published_content">Nội dung đã đăng</option>
                        <option value="campaign_history">Lịch sử chiến dịch</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label>Tags (dấu phẩy)</Label>
                      <Input
                        placeholder="bang-gia, faq, b2b"
                        value={docTags}
                        onChange={(e) => setDocTags(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label>Tiêu đề tài liệu</Label>
                    <Input
                      placeholder="Ví dụ: Bộ 10 câu hỏi thường gặp về gói dịch vụ SME"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <Label>Nội dung chi tiết (tối thiểu 20 ký tự)</Label>
                    <textarea
                      rows={5}
                      value={docContent}
                      onChange={(e) => setDocContent(e.target.value)}
                      placeholder="Nhập thông tin chính xác về sản phẩm, bảng giá, quy trình hoặc FAQ..."
                      className="w-full rounded-lg border border-border bg-background p-3 text-sm"
                      required
                    />
                  </div>

                  <Button type="submit" disabled={creatingDoc}>
                    {creatingDoc && <Loader2 className="h-4 w-4 animate-spin" />}
                    Lưu & Phân đoạn (Chunk) Tài liệu
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">
                  Tài liệu trong Workspace ({filteredDocuments.length})
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {filteredDocuments.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Chưa có tài liệu tri thức nào trong bộ lọc này.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {filteredDocuments.map((doc) => {
                    const isBusy = busyDocId === doc.id;
                    return (
                      <div
                        key={doc.id}
                        className="flex items-start justify-between gap-3 p-4 text-sm"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{doc.title}</span>
                            <Badge variant="secondary">v{doc.version}</Badge>
                            <Badge
                              variant={
                                doc.status === "active" ? "success" : "warning"
                              }
                            >
                              {doc.status === "active" ? "Đang dùng" : "Lưu trữ"}
                            </Badge>
                            <Badge variant="outline">
                              {doc.chunkCount} chunks
                            </Badge>
                            <Badge variant="outline">
                              {doc.knowledgeBaseName}
                            </Badge>
                          </div>
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {doc.content}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Cập nhật: {formatDateTime(doc.updatedAt, timezone)}
                            {doc.tags.length > 0
                              ? ` • Tags: ${doc.tags.join(", ")}`
                              : ""}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditDocument(doc)}
                            title={
                              canManage ? "Xem & Sửa (tạo phiên bản mới)" : "Xem chi tiết"
                            }
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          {canManage && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={isBusy}
                                onClick={() => handleToggleArchiveDocument(doc)}
                                title={
                                  doc.status === "active"
                                    ? "Lưu trữ (ngừng cấp cho Agent)"
                                    : "Khôi phục hoạt động"
                                }
                              >
                                {doc.status === "active" ? (
                                  <Archive className="h-4 w-4" />
                                ) : (
                                  <RotateCcw className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={isBusy}
                                onClick={() =>
                                  handleDeleteDocument(doc.id, doc.title)
                                }
                                title="Xóa tài liệu"
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
