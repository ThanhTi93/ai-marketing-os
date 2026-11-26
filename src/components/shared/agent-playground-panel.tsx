"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  CheckCircle2,
  Coins,
  Cpu,
  GitCompare,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Square,
  Star,
  Wrench,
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
import { AGENT_SCHEMA_REGISTRY } from "@/config/agent-schemas";
import {
  SUPPORTED_AI_PROVIDERS,
  type AIProviderName,
} from "@/config/ai-providers";

export interface PlaygroundAgentItem {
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
  allowedTools: string[];
  maxExecutionTimeMs: number;
  maxTokenBudget: number;
  maxCostBudgetUsd: number;
  status: string;
}

export interface PlaygroundPromptItem {
  id: string;
  version: number;
  systemPrompt: string;
  changelog: string;
  isActive: boolean;
  createdAt: string;
}

export interface PlaygroundProviderItem {
  id: string;
  provider: string;
  displayName: string;
  hasApiKey: boolean;
  keyHint: string | null;
  baseUrl: string | null;
  defaultModel: string;
  status: string;
}

interface ExecutionStepView {
  stepOrder: number;
  stepType: string;
  toolName?: string | null;
  status: string;
  summary: string;
  durationMs: number;
}

interface ExecutionResultView {
  execution: {
    id: string;
    promptVersion: number;
    provider: string;
    modelName: string;
    status: string;
    decisionSummary: string | null;
    outputPayload: Record<string, unknown> | null;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
    durationMs: number;
    errorCode: string | null;
    errorMessage: string | null;
  };
  steps: ExecutionStepView[];
}

interface AgentPlaygroundPanelProps {
  workspaceId: string;
  canManageAgents: boolean;
  canExecuteAgents: boolean;
  initialAgents: PlaygroundAgentItem[];
  initialPrompts: PlaygroundPromptItem[];
  initialProviders: PlaygroundProviderItem[];
  availableTools: Array<{
    name: string;
    description: string;
    requiredPermission: string;
  }>;
}

export function AgentPlaygroundPanel({
  workspaceId,
  canManageAgents,
  canExecuteAgents,
  initialAgents,
  initialPrompts,
  initialProviders,
  availableTools,
}: AgentPlaygroundPanelProps) {
  const router = useRouter();

  const [agents, setAgents] = React.useState(initialAgents);
  const [selectedAgentId, setSelectedAgentId] = React.useState(
    initialAgents[0]?.id ?? "",
  );
  const [prompts, setPrompts] = React.useState(initialPrompts);
  const [loadingPrompts, setLoadingPrompts] = React.useState(false);
  const [promptLoadError, setPromptLoadError] = React.useState<string | null>(
    null,
  );
  const promptFetchAbortRef = React.useRef<AbortController | null>(null);

  // Keep agents list synced when server refreshes props
  React.useEffect(() => {
    setAgents(initialAgents);
  }, [initialAgents]);

  // Create Agent modal/drawer toggle
  const [showCreateAgent, setShowCreateAgent] = React.useState(
    initialAgents.length === 0,
  );
  const [newAgentName, setNewAgentName] = React.useState(
    "AI Marketing Strategist (Demo)",
  );
  const [newAgentDept, setNewAgentDept] = React.useState("Strategy");
  const [newAgentRole, setNewAgentRole] = React.useState(
    "Chuyên gia Chiến lược Marketing",
  );
  const [newAgentProvider, setNewAgentProvider] =
    React.useState<AIProviderName>("mock");
  const [newAgentModel, setNewAgentModel] = React.useState("mock-marketing-v1");
  const [newAgentSchema, setNewAgentSchema] = React.useState(
    "general_marketing_v1",
  );
  const [newAgentTools, setNewAgentTools] = React.useState<string[]>([
    "workspace_context_reader",
    "content_length_analyzer",
  ]);
  const [newAgentPrompt, setNewAgentPrompt] = React.useState(
    "Bạn là chuyên gia chiến lược marketing tập trung vào chuyển đổi khách hàng tiềm năng chất lượng và tăng trưởng doanh thu bền vững. Luôn đưa ra đề xuất cụ thể, đo lường được và trung thực về giả định.",
  );
  const [creatingAgent, setCreatingAgent] = React.useState(false);
  const [agentFormMessage, setAgentFormMessage] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Provider config state
  const [showProviders, setShowProviders] = React.useState(false);
  const [provName, setProvName] = React.useState<AIProviderName>("openai");
  const [provDisplay, setProvDisplay] = React.useState("OpenAI");
  const [provModel, setProvModel] = React.useState("gpt-4o-mini");
  const [provApiKey, setProvApiKey] = React.useState("");
  const [savingProvider, setSavingProvider] = React.useState(false);
  const [providerFeedback, setProviderFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Prompt versioning state (seeded with active initial prompt so "+ Tạo phiên bản mới" is pre-filled)
  const initialActivePrompt =
    initialPrompts.find((p) => p.isActive) ?? initialPrompts[0];
  const [showNewPrompt, setShowNewPrompt] = React.useState(false);
  const [draftSystemPrompt, setDraftSystemPrompt] = React.useState(
    initialActivePrompt?.systemPrompt ?? "",
  );
  const [draftChangelog, setDraftChangelog] = React.useState("");
  const [savingPrompt, setSavingPrompt] = React.useState(false);
  const [promptFeedback, setPromptFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Playground Execution state
  const [userPrompt, setUserPrompt] = React.useState(
    "Đề xuất 3 góc nội dung Facebook thu hút khách hàng tiềm năng B2B cho dịch vụ tư vấn chuyển đổi số trong tuần tới.",
  );
  const [contextText, setContextText] = React.useState("");
  const [draftChannel, setDraftChannel] = React.useState<
    "facebook" | "tiktok" | "website" | "landing_page"
  >("facebook");
  const [targetAudience, setTargetAudience] = React.useState("");
  const [draftContentToCritique, setDraftContentToCritique] =
    React.useState("");

  const initialVerA = initialAgents[0]?.activePromptVersion ?? 1;
  const initialVerB =
    initialPrompts.find((p) => p.version !== initialVerA)?.version ??
    initialVerA;
  const [promptVersionA, setPromptVersionA] =
    React.useState<number>(initialVerA);
  const [compareMode, setCompareMode] = React.useState(false);
  const [promptVersionB, setPromptVersionB] =
    React.useState<number>(initialVerB);
  const [running, setRunning] = React.useState(false);
  const [runError, setRunError] = React.useState<string | null>(null);
  const [resultA, setResultA] = React.useState<ExecutionResultView | null>(null);
  const [resultB, setResultB] = React.useState<ExecutionResultView | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  // Evaluation state
  const [evalScore, setEvalScore] = React.useState(90);
  const [evalVerdict, setEvalVerdict] = React.useState<
    "PASS" | "REVISE" | "BLOCKED"
  >("PASS");
  const [evalFeedback, setEvalFeedback] = React.useState("");
  const [submittingEval, setSubmittingEval] = React.useState(false);
  const [evalMessage, setEvalMessage] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;

  async function loadAgentPrompts(agentId: string) {
    promptFetchAbortRef.current?.abort();
    const controller = new AbortController();
    promptFetchAbortRef.current = controller;

    setLoadingPrompts(true);
    setPromptLoadError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${agentId}`,
        { signal: controller.signal },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: {
          agent: PlaygroundAgentItem;
          prompts: PlaygroundPromptItem[];
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.success || !json.data) {
        setPrompts([]);
        setPromptLoadError(
          json.error?.message ?? "Không thể tải danh sách phiên bản prompt.",
        );
        return;
      }
      setPrompts(json.data.prompts);
      setPromptVersionA(json.data.agent.activePromptVersion);
      setPromptVersionB(
        json.data.prompts.find(
          (p) => p.version !== json.data!.agent.activePromptVersion,
        )?.version ?? json.data.agent.activePromptVersion,
      );
      const activeP =
        json.data.prompts.find((p) => p.isActive) ?? json.data.prompts[0];
      setDraftSystemPrompt(activeP?.systemPrompt ?? "");
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setPrompts([]);
        setPromptLoadError("Lỗi kết nối khi tải lịch sử System Prompt.");
      }
    } finally {
      if (promptFetchAbortRef.current === controller) {
        setLoadingPrompts(false);
      }
    }
  }

  function handleSelectAgent(agentId: string) {
    setSelectedAgentId(agentId);
    setResultA(null);
    setResultB(null);
    setRunError(null);
    void loadAgentPrompts(agentId);
  }

  function handleProviderSelectChange(next: AIProviderName) {
    setProvName(next);
    const meta = SUPPORTED_AI_PROVIDERS.find((p) => p.provider === next);
    if (meta) {
      setProvDisplay(meta.label);
      setProvModel(meta.defaultModel);
    }
  }

  async function handleSaveProvider(e: React.FormEvent) {
    e.preventDefault();
    setSavingProvider(true);
    setProviderFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/ai-providers`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: provName,
            displayName: provDisplay,
            defaultModel: provModel,
            ...(provApiKey.trim() ? { apiKey: provApiKey.trim() } : {}),
            status: "active",
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setProviderFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể lưu cấu hình AI Provider.",
        });
        return;
      }
      setProvApiKey("");
      setProviderFeedback({
        type: "success",
        text: "Đã mã hóa AES-256-GCM và lưu cấu hình AI Provider.",
      });
      router.refresh();
    } catch {
      setProviderFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setSavingProvider(false);
    }
  }

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    setCreatingAgent(true);
    setAgentFormMessage(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/agents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newAgentName,
          department: newAgentDept,
          role: newAgentRole,
          modelProvider: newAgentProvider,
          modelName: newAgentModel,
          inputSchemaKey: newAgentSchema,
          outputSchemaKey: newAgentSchema,
          allowedTools: newAgentTools,
          systemPrompt: newAgentPrompt,
        }),
      });
      const json = (await res.json()) as {
        success: boolean;
        data?: { agent: PlaygroundAgentItem; prompt: PlaygroundPromptItem };
        error?: { message?: string };
      };
      if (!res.ok || !json.success || !json.data) {
        setAgentFormMessage({
          type: "error",
          text: json.error?.message ?? "Không thể tạo AI Agent.",
        });
        return;
      }

      const createdAgent = json.data.agent;
      setAgents((prev) => [createdAgent, ...prev]);
      setSelectedAgentId(createdAgent.id);
      setPrompts([json.data.prompt]);
      setPromptVersionA(1);
      setPromptVersionB(1);
      setCompareMode(false);
      setDraftSystemPrompt(json.data.prompt.systemPrompt);
      setResultA(null);
      setResultB(null);
      setRunError(null);
      setShowCreateAgent(false);
      setAgentFormMessage({
        type: "success",
        text: `Đã tạo AI Agent "${createdAgent.name}" thành công.`,
      });
      router.refresh();
    } catch {
      setAgentFormMessage({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setCreatingAgent(false);
    }
  }

  async function handleCreatePromptVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAgent) return;
    setSavingPrompt(true);
    setPromptFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agents/${selectedAgent.id}/prompts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemPrompt: draftSystemPrompt,
            changelog: draftChangelog || "Cập nhật System Prompt từ Playground",
            activate: true,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { prompt: PlaygroundPromptItem };
        error?: { message?: string };
      };
      if (!res.ok || !json.success || !json.data) {
        setPromptFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể lưu phiên bản Prompt mới.",
        });
        return;
      }
      setDraftChangelog("");
      setShowNewPrompt(false);
      setPromptFeedback({
        type: "success",
        text: `Đã phát hành Prompt v${json.data.prompt.version}.`,
      });
      await loadAgentPrompts(selectedAgent.id);
      router.refresh();
    } catch {
      setPromptFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setSavingPrompt(false);
    }
  }

  async function executeSingleVersion(
    agent: PlaygroundAgentItem,
    version: number,
    signal: AbortSignal,
  ): Promise<ExecutionResultView> {
    const schemaInput: Record<string, unknown> = { prompt: userPrompt };
    if (agent.inputSchemaKey === "general_marketing_v1") {
      schemaInput.language = "vi";
    } else if (agent.inputSchemaKey === "content_draft_v1") {
      schemaInput.channel = draftChannel;
      if (targetAudience.trim()) {
        schemaInput.targetAudience = targetAudience.trim();
      }
    } else if (agent.inputSchemaKey === "content_critique_v1") {
      if (draftContentToCritique.trim()) {
        schemaInput.draftContent = draftContentToCritique.trim();
      }
    }

    const res = await fetch(
      `/api/v1/workspaces/${workspaceId}/agents/${agent.id}/execute`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({
          input: schemaInput,
          ...(contextText.trim() ? { context: contextText.trim() } : {}),
          promptVersion: version,
        }),
      },
    );
    const json = (await res.json()) as {
      success: boolean;
      data?: ExecutionResultView;
      error?: { message?: string };
    };
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.error?.message ?? "Thực thi Agent thất bại.");
    }
    return json.data;
  }

  async function handleRunExecution(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAgent) return;
    setRunning(true);
    setRunError(null);
    setEvalMessage(null);
    setResultA(null);
    setResultB(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (compareMode && prompts.length >= 2) {
        const [a, b] = await Promise.all([
          executeSingleVersion(
            selectedAgent,
            promptVersionA,
            controller.signal,
          ),
          executeSingleVersion(
            selectedAgent,
            promptVersionB,
            controller.signal,
          ),
        ]);
        setResultA(a);
        setResultB(b);
      } else {
        const a = await executeSingleVersion(
          selectedAgent,
          promptVersionA,
          controller.signal,
        );
        setResultA(a);
      }
      router.refresh();
    } catch (err) {
      if (controller.signal.aborted) {
        setRunError("Đã hủy thực thi theo yêu cầu người dùng.");
      } else {
        setRunError(
          err instanceof Error ? err.message : "Lỗi thực thi AI Agent.",
        );
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }

  async function handleSubmitEvaluation(executionId: string) {
    setSubmittingEval(true);
    setEvalMessage(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/agent-executions/${executionId}/evaluate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            score: evalScore,
            verdict: evalVerdict,
            feedback: evalFeedback,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setEvalMessage({
          type: "error",
          text: json.error?.message ?? "Gửi đánh giá thất bại.",
        });
        return;
      }
      setEvalFeedback("");
      setEvalMessage({
        type: "success",
        text: "Đã lưu đánh giá vào PostgreSQL.",
      });
    } catch {
      setEvalMessage({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setSubmittingEval(false);
    }
  }

  function renderResultCard(result: ExecutionResultView, label: string) {
    const exec = result.execution;
    return (
      <Card className="h-full">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm">
              {label} • Prompt v{exec.promptVersion}
            </CardTitle>
            <Badge
              variant={
                exec.status === "completed"
                  ? "success"
                  : exec.status === "timeout"
                    ? "warning"
                    : "destructive"
              }
            >
              {exec.status.toUpperCase()}
            </Badge>
          </div>
          <CardDescription className="flex flex-wrap gap-3 text-xs">
            <span className="inline-flex items-center gap-1">
              <Cpu className="h-3.5 w-3.5" />
              {exec.provider}/{exec.modelName}
            </span>
            <span>
              {exec.totalTokens} tokens ({exec.promptTokens} in /{" "}
              {exec.completionTokens} out)
            </span>
            <span className="inline-flex items-center gap-1">
              <Coins className="h-3.5 w-3.5" />${exec.estimatedCostUsd.toFixed(6)}
            </span>
            <span>{exec.durationMs} ms</span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {exec.errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
              <strong>{exec.errorCode}:</strong> {exec.errorMessage}
            </div>
          )}

          {exec.decisionSummary && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <p className="font-semibold text-foreground">
                Tóm tắt quyết định (Decision Summary):
              </p>
              <p className="mt-1 text-muted-foreground">
                {exec.decisionSummary}
              </p>
            </div>
          )}

          {exec.outputPayload && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-foreground">
                Structured Output (Đã xác thực Zod):
              </p>
              <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs">
                {JSON.stringify(exec.outputPayload, null, 2)}
              </pre>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-semibold text-foreground">
              Các bước thực thi & Kiểm soát công cụ ({result.steps.length} bước):
            </p>
            <ul className="space-y-1.5">
              {result.steps.map((step) => (
                <li
                  key={step.stepOrder}
                  className="flex items-start justify-between gap-2 rounded-md border border-border bg-muted/20 px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-medium">
                      #{step.stepOrder} {step.stepType}
                      {step.toolName ? ` (${step.toolName})` : ""}
                    </span>
                    <p className="text-muted-foreground">{step.summary}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge
                      variant={
                        step.status === "ok"
                          ? "success"
                          : step.status === "denied"
                            ? "warning"
                            : "destructive"
                      }
                    >
                      {step.status}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {step.durationMs}ms
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Agent Playground — Bộ máy AI dùng chung
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chạy thử AI Agent, kiểm chứng Structured Output (Zod), kiểm soát
            Tool Permission, theo dõi Token/Chi phí và so sánh phiên bản System
            Prompt.
          </p>
        </div>

        {canManageAgents && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowProviders((v) => !v)}
            >
              <KeyRound className="h-4 w-4" />
              Cấu hình AI Providers ({initialProviders.length})
            </Button>
            <Button
              type="button"
              onClick={() => setShowCreateAgent((v) => !v)}
            >
              <Plus className="h-4 w-4" />
              Tạo AI Agent mới
            </Button>
          </div>
        )}
      </div>

      {/* AI Provider Configuration Panel */}
      {showProviders && canManageAgents && (
        <Card>
          <CardHeader>
            <CardTitle>Nhà cung cấp mô hình AI (Mã hóa AES-256-GCM)</CardTitle>
            <CardDescription>
              Hỗ trợ OpenAI, Google Gemini, Anthropic Claude và Mock Provider
              ($0). API Key được mã hóa trước khi lưu PostgreSQL và không bao
              giờ hiển thị lại dạng plaintext.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={handleSaveProvider}
              className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="space-y-1">
                <Label htmlFor="prov-select">Nhà cung cấp</Label>
                <select
                  id="prov-select"
                  value={provName}
                  onChange={(e) =>
                    handleProviderSelectChange(e.target.value as AIProviderName)
                  }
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
                <Label htmlFor="prov-model">Model mặc định</Label>
                <Input
                  id="prov-model"
                  value={provModel}
                  onChange={(e) => setProvModel(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="prov-key">
                  API Key {provName === "mock" ? "(không cần)" : "(tùy chọn nếu đã đặt ENV)"}
                </Label>
                <Input
                  id="prov-key"
                  type="password"
                  placeholder={provName === "mock" ? "Không yêu cầu" : "sk-..."}
                  value={provApiKey}
                  onChange={(e) => setProvApiKey(e.target.value)}
                  disabled={provName === "mock"}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={savingProvider}
                >
                  {savingProvider && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Lưu Provider
                </Button>
              </div>
            </form>

            {providerFeedback && (
              <p
                className={
                  providerFeedback.type === "success"
                    ? "text-xs text-emerald-600 dark:text-emerald-400"
                    : "text-xs text-destructive"
                }
              >
                {providerFeedback.text}
              </p>
            )}

            {initialProviders.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {initialProviders.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="font-medium">{p.provider}</span>
                    <span className="text-muted-foreground">
                      ({p.defaultModel})
                    </span>
                    {p.hasApiKey && p.keyHint && (
                      <Badge variant="outline">{p.keyHint}</Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Create New Agent Form */}
      {showCreateAgent && canManageAgents && (
        <Card>
          <CardHeader>
            <CardTitle>Khởi tạo AI Agent mới</CardTitle>
            <CardDescription>
              Mọi Agent chạy trên cùng một Agent Engine. Bạn có thể chọn{" "}
              <strong>mock / mock-marketing-v1</strong> để thử nghiệm ngay lập
              tức ở chi phí $0, sau đó đổi sang OpenAI/Gemini/Claude bất cứ lúc
              nào.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateAgent} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="agent-name">Tên Agent</Label>
                  <Input
                    id="agent-name"
                    value={newAgentName}
                    onChange={(e) => setNewAgentName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="agent-dept">Phòng ban</Label>
                  <Input
                    id="agent-dept"
                    value={newAgentDept}
                    onChange={(e) => setNewAgentDept(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="agent-role">Vai trò</Label>
                  <Input
                    id="agent-role"
                    value={newAgentRole}
                    onChange={(e) => setNewAgentRole(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="agent-provider">Model Provider</Label>
                  <select
                    id="agent-provider"
                    value={newAgentProvider}
                    onChange={(e) => {
                      const val = e.target.value as AIProviderName;
                      setNewAgentProvider(val);
                      const def = SUPPORTED_AI_PROVIDERS.find(
                        (p) => p.provider === val,
                      );
                      if (def) setNewAgentModel(def.defaultModel);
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
                  <Label htmlFor="agent-model">Model Name</Label>
                  <Input
                    id="agent-model"
                    value={newAgentModel}
                    onChange={(e) => setNewAgentModel(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="agent-schema">Structured I/O Schema</Label>
                  <select
                    id="agent-schema"
                    value={newAgentSchema}
                    onChange={(e) => setNewAgentSchema(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                  >
                    {Object.values(AGENT_SCHEMA_REGISTRY).map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Allowed Tools (Cấp quyền theo Allowlist)</Label>
                <div className="flex flex-wrap gap-2">
                  {availableTools.map((tool) => {
                    const active = newAgentTools.includes(tool.name);
                    return (
                      <button
                        key={tool.name}
                        type="button"
                        onClick={() =>
                          setNewAgentTools((prev) =>
                            prev.includes(tool.name)
                              ? prev.filter((x) => x !== tool.name)
                              : [...prev, tool.name],
                          )
                        }
                        className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-mono transition-colors ${
                          active
                            ? "border-primary bg-accent font-medium text-accent-foreground"
                            : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {tool.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="agent-prompt">System Prompt (v1)</Label>
                <textarea
                  id="agent-prompt"
                  rows={4}
                  value={newAgentPrompt}
                  onChange={(e) => setNewAgentPrompt(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  required
                />
              </div>

              {agentFormMessage && (
                <p
                  className={
                    agentFormMessage.type === "success"
                      ? "text-xs text-emerald-600 dark:text-emerald-400"
                      : "text-xs text-destructive"
                  }
                >
                  {agentFormMessage.text}
                </p>
              )}

              <div className="flex gap-2">
                <Button type="submit" disabled={creatingAgent}>
                  {creatingAgent && <Loader2 className="h-4 w-4 animate-spin" />}
                  Tạo Agent
                </Button>
                {agents.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowCreateAgent(false)}
                  >
                    Đóng
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Main Playground Area */}
      {agents.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            <Bot className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
            Workspace này chưa có AI Agent nào. Hãy tạo Agent đầu tiên ở biểu
            mẫu phía trên để bắt đầu thử nghiệm Playground.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Agent Selection, Prompt Versioning & Execution Input */}
          <div className="space-y-4 lg:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Cấu hình phiên chạy thử</CardTitle>
                <CardDescription>
                  Chọn Agent, phiên bản System Prompt và nhập yêu cầu.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="select-agent">AI Agent</Label>
                  <select
                    id="select-agent"
                    value={selectedAgentId}
                    onChange={(e) => handleSelectAgent(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.modelProvider}/{a.modelName})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedAgent && (
                  <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">{selectedAgent.department}</Badge>
                      <Badge variant="outline">
                        Schema: {selectedAgent.outputSchemaKey}
                      </Badge>
                      <Badge variant="outline">
                        Budget: {selectedAgent.maxTokenBudget} tok / $
                        {selectedAgent.maxCostBudgetUsd}
                      </Badge>
                    </div>
                    <p className="flex items-center gap-1 text-muted-foreground">
                      <Wrench className="h-3.5 w-3.5" />
                      Tools:{" "}
                      {selectedAgent.allowedTools.length > 0
                        ? selectedAgent.allowedTools.join(", ")
                        : "Không có"}
                    </p>
                  </div>
                )}

                {/* Prompt Version Picker & A/B Compare */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="prompt-ver-a">Phiên bản System Prompt</Label>
                    {canManageAgents && selectedAgent && (
                      <button
                        type="button"
                        onClick={() => setShowNewPrompt((v) => !v)}
                        className="cursor-pointer text-xs font-medium text-primary hover:underline"
                      >
                        + Tạo phiên bản mới
                      </button>
                    )}
                  </div>

                  {promptLoadError && (
                    <p className="text-xs text-destructive">{promptLoadError}</p>
                  )}

                  {loadingPrompts ? (
                    <p className="text-xs text-muted-foreground">
                      Đang tải lịch sử prompt...
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        id="prompt-ver-a"
                        value={promptVersionA}
                        onChange={(e) =>
                          setPromptVersionA(Number(e.target.value))
                        }
                        className="flex h-9 flex-1 rounded-lg border border-border bg-background px-3 text-sm"
                      >
                        {prompts.map((p) => (
                          <option key={p.id} value={p.version}>
                            v{p.version} {p.isActive ? "(Active)" : ""} —{" "}
                            {p.changelog || "System Prompt"}
                          </option>
                        ))}
                      </select>

                      {prompts.length >= 2 && (
                        <Button
                          type="button"
                          variant={compareMode ? "default" : "outline"}
                          size="sm"
                          onClick={() => setCompareMode((v) => !v)}
                        >
                          <GitCompare className="h-3.5 w-3.5" />
                          So sánh A/B
                        </Button>
                      )}
                    </div>
                  )}

                  {compareMode && prompts.length >= 2 && (
                    <div className="space-y-1">
                      <Label htmlFor="prompt-ver-b">
                        Phiên bản B để so sánh
                      </Label>
                      <select
                        id="prompt-ver-b"
                        value={promptVersionB}
                        onChange={(e) =>
                          setPromptVersionB(Number(e.target.value))
                        }
                        className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                      >
                        {prompts.map((p) => (
                          <option key={p.id} value={p.version}>
                            v{p.version} — {p.changelog || "System Prompt"}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {showNewPrompt && canManageAgents && (
                  <form
                    onSubmit={handleCreatePromptVersion}
                    className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-3"
                  >
                    <Label htmlFor="new-sys-prompt">
                      Nội dung System Prompt phiên bản mới
                    </Label>
                    <textarea
                      id="new-sys-prompt"
                      rows={4}
                      value={draftSystemPrompt}
                      onChange={(e) => setDraftSystemPrompt(e.target.value)}
                      className="w-full rounded-lg border border-border bg-background p-2.5 text-xs"
                      required
                    />
                    <Input
                      placeholder="Ghi chú thay đổi (changelog)..."
                      value={draftChangelog}
                      onChange={(e) => setDraftChangelog(e.target.value)}
                    />
                    {promptFeedback && (
                      <p
                        className={
                          promptFeedback.type === "success"
                            ? "text-xs text-emerald-600"
                            : "text-xs text-destructive"
                        }
                      >
                        {promptFeedback.text}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={savingPrompt}>
                        {savingPrompt && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        Lưu & Kích hoạt phiên bản mới
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowNewPrompt(false)}
                      >
                        Hủy
                      </Button>
                    </div>
                  </form>
                )}

                {/* Execution Input Form */}
                <form onSubmit={handleRunExecution} className="space-y-3">
                  {selectedAgent?.inputSchemaKey === "content_draft_v1" && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="pg-channel">Kênh triển khai</Label>
                        <select
                          id="pg-channel"
                          value={draftChannel}
                          onChange={(e) =>
                            setDraftChannel(
                              e.target.value as
                                | "facebook"
                                | "tiktok"
                                | "website"
                                | "landing_page",
                            )
                          }
                          className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                        >
                          <option value="facebook">Facebook</option>
                          <option value="tiktok">TikTok Script</option>
                          <option value="website">Website SEO</option>
                          <option value="landing_page">Landing Page</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="pg-audience">Khách hàng mục tiêu</Label>
                        <Input
                          id="pg-audience"
                          placeholder="Ví dụ: Chủ doanh nghiệp SME"
                          value={targetAudience}
                          onChange={(e) => setTargetAudience(e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  {selectedAgent?.inputSchemaKey === "content_critique_v1" && (
                    <div className="space-y-1">
                      <Label htmlFor="pg-draft-critique">
                        Bản nháp cần phản biện
                      </Label>
                      <textarea
                        id="pg-draft-critique"
                        rows={3}
                        value={draftContentToCritique}
                        onChange={(e) =>
                          setDraftContentToCritique(e.target.value)
                        }
                        placeholder="Dán nội dung bài viết cần AI Critic đánh giá..."
                        className="w-full rounded-lg border border-border bg-background p-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="pg-prompt">Yêu cầu thực thi</Label>
                    <textarea
                      id="pg-prompt"
                      rows={4}
                      value={userPrompt}
                      onChange={(e) => setUserPrompt(e.target.value)}
                      placeholder="Nhập yêu cầu cho AI Agent..."
                      className="w-full rounded-lg border border-border bg-background p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="pg-context">
                      Ngữ cảnh bổ sung (Tùy chọn — được bọc chống Prompt
                      Injection)
                    </Label>
                    <textarea
                      id="pg-context"
                      rows={2}
                      value={contextText}
                      onChange={(e) => setContextText(e.target.value)}
                      placeholder="Thông tin sản phẩm, chân dung khách hàng, chiến dịch..."
                      className="w-full rounded-lg border border-border bg-background p-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  {runError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                      {runError}
                    </div>
                  )}

                  {canExecuteAgents ? (
                    <div className="flex gap-2">
                      <Button
                        type="submit"
                        className="flex-1"
                        disabled={running || !selectedAgent}
                      >
                        {running ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                        {compareMode
                          ? "Chạy so sánh 2 phiên bản Prompt"
                          : "Thực thi Agent"}
                      </Button>
                      {running && (
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => abortRef.current?.abort()}
                        >
                          <Square className="h-4 w-4" />
                          Hủy
                        </Button>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Vai trò của bạn chưa có quyền <code>agents:execute</code>.
                    </p>
                  )}
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Right Column: Structured Output, Steps & Human Evaluation */}
          <div className="space-y-4 lg:col-span-7">
            {!resultA ? (
              <Card>
                <CardContent className="py-16 text-center text-sm text-muted-foreground">
                  <Play className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
                  Nhấn <strong>Thực thi Agent</strong> để xem Structured Output,
                  nhật ký từng bước thực thi, token usage và chi phí thực tế.
                </CardContent>
              </Card>
            ) : (
              <>
                <div
                  className={
                    resultB ? "grid gap-4 xl:grid-cols-2" : "space-y-4"
                  }
                >
                  {renderResultCard(resultA, resultB ? "Phiên bản A" : "Kết quả")}
                  {resultB && renderResultCard(resultB, "Phiên bản B")}
                </div>

                {/* Human Evaluation Form for Primary Execution */}
                {canExecuteAgents && (
                  <Card>
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2">
                        <Star className="h-4 w-4 text-amber-500" />
                        <CardTitle className="text-sm">
                          Đánh giá & Phản hồi chất lượng (Execution Evaluation)
                        </CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="w-28 space-y-1">
                          <Label htmlFor="eval-score">Điểm (0–100)</Label>
                          <Input
                            id="eval-score"
                            type="number"
                            min={0}
                            max={100}
                            value={evalScore}
                            onChange={(e) =>
                              setEvalScore(Number(e.target.value))
                            }
                          />
                        </div>
                        <div className="w-36 space-y-1">
                          <Label htmlFor="eval-verdict">Phán quyết</Label>
                          <select
                            id="eval-verdict"
                            value={evalVerdict}
                            onChange={(e) =>
                              setEvalVerdict(
                                e.target.value as "PASS" | "REVISE" | "BLOCKED",
                              )
                            }
                            className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                          >
                            <option value="PASS">PASS</option>
                            <option value="REVISE">REVISE</option>
                            <option value="BLOCKED">BLOCKED</option>
                          </select>
                        </div>
                        <div className="min-w-[200px] flex-1 space-y-1">
                          <Label htmlFor="eval-note">Góp ý cải tiến</Label>
                          <Input
                            id="eval-note"
                            placeholder="Nhận xét về độ sát khách hàng, hook, CTA..."
                            value={evalFeedback}
                            onChange={(e) => setEvalFeedback(e.target.value)}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={submittingEval}
                          onClick={() =>
                            handleSubmitEvaluation(resultA.execution.id)
                          }
                        >
                          {submittingEval && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          Lưu đánh giá
                        </Button>
                      </div>
                      {evalMessage && (
                        <p
                          className={
                            evalMessage.type === "success"
                              ? "text-xs text-emerald-600 dark:text-emerald-400"
                              : "text-xs text-destructive"
                          }
                        >
                          {evalMessage.text}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
