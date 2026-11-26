"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Bot,
  Copy,
  Loader2,
  PauseCircle,
  PlayCircle,
  Search,
  Settings2,
  Sparkles,
  TerminalSquare,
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
import {
  SUPPORTED_AI_PROVIDERS,
  type AIProviderName,
} from "@/config/ai-providers";

export interface WorkforceAgentItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  department: string;
  role: string;
  objective: string;
  activePromptVersion: number;
  modelProvider: string;
  modelName: string;
  inputSchemaKey: string;
  outputSchemaKey: string;
  knowledgeSourceIds: string[];
  allowedTools: string[];
  maxTokenBudget: number;
  maxCostBudgetUsd: number;
  status: string;
}

export interface WorkforceKnowledgeBaseOption {
  id: string;
  name: string;
  category: string;
  documentCount: number;
}

interface AIWorkforcePanelProps {
  workspaceId: string;
  canManageAgents: boolean;
  agents: WorkforceAgentItem[];
  knowledgeBases: WorkforceKnowledgeBaseOption[];
  availableTools: Array<{ name: string; description: string }>;
}

export function AIWorkforcePanel({
  workspaceId,
  canManageAgents,
  agents,
  knowledgeBases,
  availableTools,
}: AIWorkforcePanelProps) {
  const router = useRouter();

  const [search, setSearch] = React.useState("");
  const [departmentFilter, setDepartmentFilter] = React.useState("ALL");
  const [seeding, setSeeding] = React.useState(false);
  const [busyAgentId, setBusyAgentId] = React.useState<string | null>(null);
  const [editingAgentId, setEditingAgentId] = React.useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Edit drawer state
  const [editProvider, setEditProvider] =
    React.useState<AIProviderName>("mock");
  const [editModel, setEditModel] = React.useState("");
  const [editTokenBudget, setEditTokenBudget] = React.useState(8000);
  const [editCostBudget, setEditCostBudget] = React.useState(0.25);
  const [editKbIds, setEditKbIds] = React.useState<string[]>([]);
  const [editTools, setEditTools] = React.useState<string[]>([]);

  const departments = React.useMemo(
    () => Array.from(new Set(agents.map((a) => a.department))).sort(),
    [agents],
  );

  const filteredAgents = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((a) => {
      if (departmentFilter !== "ALL" && a.department !== departmentFilter) {
        return false;
      }
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.department.toLowerCase().includes(q)
      );
    });
  }, [agents, departmentFilter, search]);

  const activeCount = agents.filter((a) => a.status === "active").length;

  const editFormRef = React.useRef<HTMLDivElement | null>(null);

  function openEdit(agent: WorkforceAgentItem) {
    setEditingAgentId(agent.id);
    setEditProvider(agent.modelProvider as AIProviderName);
    setEditModel(agent.modelName);
    setEditTokenBudget(agent.maxTokenBudget);
    setEditCostBudget(Number(agent.maxCostBudgetUsd.toFixed(4)));
    setEditKbIds([...agent.knowledgeSourceIds]);
    setEditTools([...agent.allowedTools]);
    setFeedback(null);
    setTimeout(() => {
      editFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  }

  async function handleSeed18Agents() {
    setSeeding(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/seed-defaults`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { createdCount: number; skippedCount: number };
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể khởi tạo 18 AI Agent.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Đã khởi tạo mới ${json.data?.createdCount ?? 0} Agent (bỏ qua ${json.data?.skippedCount ?? 0} Agent đã có).`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setSeeding(false);
    }
  }

  async function handleToggleStatus(agent: WorkforceAgentItem) {
    setBusyAgentId(agent.id);
    setFeedback(null);
    const nextStatus = agent.status === "active" ? "paused" : "active";
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agent.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể đổi trạng thái Agent.",
        });
        return;
      }
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleCloneAgent(agent: WorkforceAgentItem) {
    setBusyAgentId(agent.id);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agent.id}/clone`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể nhân bản Agent.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Đã nhân bản "${agent.name}" thành công.`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAgentId) return;
    setBusyAgentId(editingAgentId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${editingAgentId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            modelProvider: editProvider,
            modelName: editModel,
            maxTokenBudget: editTokenBudget,
            maxCostBudgetUsd: editCostBudget,
            knowledgeSourceIds: editKbIds,
            allowedTools: editTools,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Cập nhật cấu hình Agent thất bại.",
        });
        return;
      }
      setEditingAgentId(null);
      setFeedback({
        type: "success",
        text: "Đã lưu cấu hình Model, Tools và Kho tri thức cho Agent.",
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setBusyAgentId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Đội ngũ AI Workforce ({agents.length} Agent)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý 18 AI Marketing Agent chuyên môn hóa: cấu hình model, bật/tắt,
            nhân bản, cấp quyền tool và gán Kho tri thức doanh nghiệp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageAgents && (
            <Button
              type="button"
              onClick={handleSeed18Agents}
              disabled={seeding}
            >
              {seeding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Khởi tạo 18 AI Agent mặc định
            </Button>
          )}
          <Link
            href="/agent-playground"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            <TerminalSquare className="h-4 w-4" />
            Mở Playground
          </Link>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tổng số AI Agent</CardDescription>
            <CardTitle className="text-2xl">{agents.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Đang hoạt động / Tạm dừng</CardDescription>
            <CardTitle className="text-2xl">
              {activeCount} / {agents.length - activeCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Kho tri thức khả dụng</CardDescription>
            <CardTitle className="text-2xl">{knowledgeBases.length}</CardTitle>
          </CardHeader>
        </Card>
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

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Tìm theo tên, vai trò, phòng ban..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Lọc theo phòng ban"
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          className="h-9 rounded-lg border border-border bg-card px-3 text-sm"
        >
          <option value="ALL">Tất cả phòng ban ({agents.length})</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {/* Inline Edit Drawer */}
      <div ref={editFormRef} />
      {editingAgentId && canManageAgents && (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle className="text-base">
              Cấu hình Agent:{" "}
              {agents.find((a) => a.id === editingAgentId)?.name}
            </CardTitle>
            <CardDescription>
              Đổi nhà cung cấp model, hạn mức token/chi phí, tool allowlist và
              gán Kho tri thức cho Agent.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <Label>Model Provider</Label>
                  <select
                    value={editProvider}
                    onChange={(e) => {
                      const next = e.target.value as AIProviderName;
                      setEditProvider(next);
                      const def = SUPPORTED_AI_PROVIDERS.find(
                        (p) => p.provider === next,
                      );
                      if (def) setEditModel(def.defaultModel);
                    }}
                    className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                  >
                    {SUPPORTED_AI_PROVIDERS.map((p) => (
                      <option key={p.provider} value={p.provider}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Model Name</Label>
                  <Input
                    value={editModel}
                    onChange={(e) => setEditModel(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max Token Budget</Label>
                  <Input
                    type="number"
                    min={100}
                    max={200000}
                    value={editTokenBudget}
                    onChange={(e) => setEditTokenBudget(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max Cost Budget ($)</Label>
                  <Input
                    type="number"
                    step="0.05"
                    min={0}
                    max={10}
                    value={editCostBudget}
                    onChange={(e) => setEditCostBudget(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Allowed Tools</Label>
                <div className="flex flex-wrap gap-2">
                  {availableTools.map((t) => {
                    const checked = editTools.includes(t.name);
                    return (
                      <button
                        key={t.name}
                        type="button"
                        onClick={() =>
                          setEditTools((prev) =>
                            prev.includes(t.name)
                              ? prev.filter((x) => x !== t.name)
                              : [...prev, t.name],
                          )
                        }
                        className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono text-xs ${
                          checked
                            ? "border-primary bg-accent font-medium text-accent-foreground"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Gán Kho tri thức (Knowledge Bases)</Label>
                {knowledgeBases.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Chưa có Kho tri thức nào. Hãy tạo trong mục{" "}
                    <Link
                      href="/knowledge-base"
                      className="text-primary underline"
                    >
                      Kho tri thức
                    </Link>
                    .
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {knowledgeBases.map((kb) => {
                      const checked = editKbIds.includes(kb.id);
                      return (
                        <button
                          key={kb.id}
                          type="button"
                          onClick={() =>
                            setEditKbIds((prev) =>
                              prev.includes(kb.id)
                                ? prev.filter((x) => x !== kb.id)
                                : [...prev, kb.id],
                            )
                          }
                          className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs ${
                            checked
                              ? "border-primary bg-accent font-medium text-accent-foreground"
                              : "border-border bg-background text-muted-foreground"
                          }`}
                        >
                          {kb.name} ({kb.documentCount} tài liệu)
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <Button type="submit" disabled={busyAgentId === editingAgentId}>
                  {busyAgentId === editingAgentId && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Lưu cấu hình
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditingAgentId(null)}
                >
                  Đóng
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Agent Cards Grid */}
      {filteredAgents.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Bot className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
            {agents.length === 0
              ? 'Chưa có AI Agent nào trong workspace. Nhấn "Khởi tạo 18 AI Agent mặc định" để kích hoạt trọn bộ đội ngũ AI Marketing.'
              : "Không tìm thấy Agent phù hợp bộ lọc."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {filteredAgents.map((agent) => {
            const isBusy = busyAgentId === agent.id;
            return (
              <Card key={agent.id} className="flex flex-col">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary">{agent.department}</Badge>
                        <Badge
                          variant={
                            agent.status === "active"
                              ? "success"
                              : agent.status === "archived"
                                ? "outline"
                                : "warning"
                          }
                        >
                          {agent.status === "active"
                            ? "Hoạt động"
                            : agent.status === "archived"
                              ? "Lưu trữ"
                              : "Tạm dừng"}
                        </Badge>
                      </div>
                      <CardTitle className="mt-2 truncate text-base">
                        {agent.name}
                      </CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {agent.role}
                      </p>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between gap-4">
                  <div className="space-y-2.5 text-xs">
                    <p className="line-clamp-3 text-muted-foreground">
                      {agent.description || agent.objective}
                    </p>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      <Badge variant="outline">
                        {agent.modelProvider}/{agent.modelName}
                      </Badge>
                      <Badge variant="outline">
                        v{agent.activePromptVersion}
                      </Badge>
                      <Badge variant="outline">{agent.outputSchemaKey}</Badge>
                    </div>
                    <p className="flex items-center gap-1.5 text-muted-foreground">
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      {agent.knowledgeSourceIds.length} Kho tri thức •{" "}
                      {agent.allowedTools.length} Tools • $
                      {Number(agent.maxCostBudgetUsd.toFixed(4))}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                    <Link
                      href={`/agent-playground?agentId=${encodeURIComponent(agent.id)}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      <TerminalSquare className="h-3.5 w-3.5" />
                      Chạy thử
                    </Link>

                    {canManageAgents && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => openEdit(agent)}
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                          Cấu hình
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleToggleStatus(agent)}
                          title={
                            agent.status === "active" ? "Tạm dừng" : "Kích hoạt"
                          }
                        >
                          {agent.status === "active" ? (
                            <PauseCircle className="h-3.5 w-3.5" />
                          ) : (
                            <PlayCircle className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleCloneAgent(agent)}
                          title="Nhân bản Agent"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </>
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
