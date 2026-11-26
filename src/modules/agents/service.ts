import "server-only";
import crypto from "crypto";
import { DEFAULT_18_MARKETING_AGENTS } from "@/config/default-agents";
import { hasPermission } from "@/config/permissions";
import { AgentExecutor } from "@/core/agent-engine/executor";
import {
  assertSafeAIProviderBaseUrl,
  createAIModelProvider,
} from "@/core/ai/provider-registry";
import type { AIModelProvider, AIProviderName } from "@/core/ai/types";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { decryptSecret, encryptSecret } from "@/core/security/encryption";
import { createDefaultToolRegistry } from "@/core/tools/registry";
import { getEnv } from "@/lib/env";
import { redactSensitiveData, scrubSensitiveString } from "@/lib/logger";
import { slugify } from "@/lib/utils";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import { KnowledgeService } from "@/modules/knowledge/service";
import type { RequestActor, UserActor } from "@/types/auth";
import { AgentRepository } from "./repository";
import type {
  CreateAgentInput,
  CreateAgentPromptInput,
  EvaluateExecutionInput,
  ExecuteAgentInput,
  UpdateAgentInput,
  UpsertAIProviderInput,
} from "./schemas";

function maskApiKey(rawKey: string): string {
  if (rawKey.length <= 8) return "****";
  return `${rawKey.slice(0, 4)}…${rawKey.slice(-4)}`;
}

export class AgentService {
  constructor(
    private readonly repo: AgentRepository = new AgentRepository(),
    private readonly executor: AgentExecutor = new AgentExecutor(
      createDefaultToolRegistry(),
    ),
    private readonly providerFactory: typeof createAIModelProvider = createAIModelProvider,
    private readonly audit: typeof recordAuditLog = recordAuditLog,
    private readonly knowledgeRepo?: KnowledgeRepository | null,
    private readonly knowledgeService?: KnowledgeService | null,
  ) { }

  private getKnowledgeRepo(): KnowledgeRepository {
    return this.knowledgeRepo ?? new KnowledgeRepository();
  }

  private getKnowledgeService(): KnowledgeService | null {
    if (this.knowledgeService === null) {
      return null;
    }
    return (
      this.knowledgeService ??
      new KnowledgeService(this.getKnowledgeRepo(), this.audit)
    );
  }

  private async assertKnowledgeSourcesOwnedByWorkspace(
    workspaceId: string,
    knowledgeSourceIds: readonly string[],
  ): Promise<void> {
    if (knowledgeSourceIds.length === 0) return;
    const uniqueIds = Array.from(new Set(knowledgeSourceIds));
    const owned = await this.getKnowledgeRepo().findKnowledgeBasesByIds(
      workspaceId,
      uniqueIds,
    );
    if (owned.length !== uniqueIds.length) {
      throw new ValidationError(
        "Một hoặc nhiều Kho tri thức không tồn tại trong workspace này.",
      );
    }
  }

  async listProviders(workspaceId: string) {
    return this.repo.listProviders(workspaceId);
  }

  async upsertProvider(
    actor: UserActor,
    workspaceId: string,
    input: UpsertAIProviderInput,
    correlationId: string,
  ) {
    let normalizedBaseUrl: string | null = null;
    if (input.baseUrl && input.baseUrl.trim()) {
      normalizedBaseUrl = assertSafeAIProviderBaseUrl(input.baseUrl);
    }

    const existing = await this.repo.findProviderWithSecret(
      workspaceId,
      input.provider,
    );
    const prevBaseUrl = existing?.baseUrl ?? null;
    const baseUrlChanged = normalizedBaseUrl !== prevBaseUrl;
    if (
      input.provider !== "mock" &&
      normalizedBaseUrl &&
      baseUrlChanged &&
      !input.apiKey
    ) {
      throw new ValidationError(
        "Khi thiết lập hoặc thay đổi Custom Base URL, bắt buộc phải cung cấp lại API Key mới để tránh lộ khóa đã lưu.",
      );
    }

    let encryptedApiKey: string | null | undefined = undefined;
    let keyHint: string | null | undefined = undefined;

    if (input.provider === "mock") {
      encryptedApiKey = null;
      keyHint = null;
    } else if (input.apiKey) {
      const env = getEnv();
      encryptedApiKey = encryptSecret(input.apiKey, env.ENCRYPTION_MASTER_KEY);
      keyHint = maskApiKey(input.apiKey);
    }

    const saved = await this.repo.upsertProvider({
      workspaceId,
      provider: input.provider,
      displayName: input.displayName,
      encryptedApiKey,
      keyHint,
      baseUrl: normalizedBaseUrl,
      defaultModel: input.defaultModel,
      status: input.status,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "ai_provider.upserted",
      resourceType: "ai_provider",
      resourceId: saved.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        provider: saved.provider,
        defaultModel: saved.defaultModel,
        status: saved.status,
        hasCustomBaseUrl: Boolean(normalizedBaseUrl),
        updatedApiKey: Boolean(input.apiKey),
      },
    });

    return saved;
  }

  async listAgents(workspaceId: string) {
    return this.repo.listAgents(workspaceId);
  }

  async getAgentDetail(workspaceId: string, agentId: string) {
    const agent = await this.repo.findAgentById(workspaceId, agentId);
    if (!agent) {
      throw new NotFoundError("Không tìm thấy AI Agent trong workspace này.");
    }
    const prompts = await this.repo.listPrompts(workspaceId, agentId);
    return { agent, prompts };
  }

  async createAgent(
    actor: UserActor,
    workspaceId: string,
    input: CreateAgentInput,
    correlationId: string,
  ) {
    const slug = input.slug ?? slugify(input.name);
    if (!slug || slug.length < 2) {
      throw new ValidationError("Không thể tạo slug hợp lệ từ tên Agent.");
    }

    const existing = await this.repo.findAgentBySlug(workspaceId, slug);
    if (existing) {
      throw new ConflictError(`AI Agent với slug '${slug}' đã tồn tại.`);
    }

    const registry = createDefaultToolRegistry();
    for (const toolName of input.allowedTools) {
      if (!registry.get(toolName)) {
        throw new ValidationError(
          `Tool '${toolName}' không tồn tại trong Tool Registry.`,
        );
      }
    }

    await this.assertKnowledgeSourcesOwnedByWorkspace(
      workspaceId,
      input.knowledgeSourceIds,
    );

    const created = await this.repo.createAgentWithInitialPrompt({
      workspaceId,
      name: input.name,
      slug,
      description: input.description,
      department: input.department,
      role: input.role,
      objective: input.objective,
      responsibilities: input.responsibilities,
      systemPrompt: input.systemPrompt,
      modelProvider: input.modelProvider,
      modelName: input.modelName,
      modelParams: input.modelParams,
      inputSchemaKey: input.inputSchemaKey,
      outputSchemaKey: input.outputSchemaKey,
      knowledgeSourceIds: input.knowledgeSourceIds,
      allowedTools: input.allowedTools,
      permissions: input.permissions,
      maxExecutionTimeMs: input.maxExecutionTimeMs,
      maxTokenBudget: input.maxTokenBudget,
      maxCostBudgetUsd: input.maxCostBudgetUsd,
      createdByUserId: actor.userId,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "agent.created",
      resourceType: "ai_agent",
      resourceId: created.agent.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        slug: created.agent.slug,
        modelProvider: created.agent.modelProvider,
        modelName: created.agent.modelName,
      },
    });

    return created;
  }

  async seedDefault18Agents(
    actor: UserActor,
    workspaceId: string,
    correlationId: string,
  ): Promise<{ createdCount: number; skippedCount: number; totalAgents: number }> {
    const existing = await this.repo.listAgents(workspaceId);
    const existingSlugs = new Set(existing.map((a) => a.slug));

    let createdCount = 0;
    let skippedCount = 0;

    for (const bp of DEFAULT_18_MARKETING_AGENTS) {
      if (existingSlugs.has(bp.slug)) {
        skippedCount++;
        continue;
      }
      await this.repo.createAgentWithInitialPrompt({
        workspaceId,
        name: bp.name,
        slug: bp.slug,
        description: bp.description,
        department: bp.department,
        role: bp.role,
        objective: bp.objective,
        responsibilities: [...bp.responsibilities],
        systemPrompt: bp.systemPrompt,
        modelProvider: "mock",
        modelName: "mock-marketing-v1",
        modelParams: { temperature: 0.4, maxOutputTokens: 2048 },
        inputSchemaKey: bp.inputSchemaKey,
        outputSchemaKey: bp.outputSchemaKey,
        knowledgeSourceIds: [],
        allowedTools: [...bp.allowedTools],
        permissions: [...bp.permissions],
        evaluationCriteria: [...bp.evaluationCriteria],
        maxExecutionTimeMs: 30_000,
        maxTokenBudget: bp.maxTokenBudget,
        maxCostBudgetUsd: bp.maxCostBudgetUsd,
        createdByUserId: actor.userId,
      });
      createdCount++;
    }

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "agents.seeded_default_18",
      resourceType: "ai_agent",
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { createdCount, skippedCount },
    });

    return {
      createdCount,
      skippedCount,
      totalAgents: existing.length + createdCount,
    };
  }

  async cloneAgent(
    actor: UserActor,
    workspaceId: string,
    agentId: string,
    correlationId: string,
  ) {
    const source = await this.repo.findAgentById(workspaceId, agentId);
    if (!source) {
      throw new NotFoundError("Không tìm thấy AI Agent cần nhân bản.");
    }

    const activePrompt = await this.repo.findPromptVersion(
      workspaceId,
      source.id,
      source.activePromptVersion,
    );

    const suffix = crypto.randomBytes(2).toString("hex");
    const clonedSlug = `${source.slug.slice(0, 48)}-copy-${suffix}`;

    const created = await this.repo.createAgentWithInitialPrompt({
      workspaceId,
      name: `${source.name} (Bản sao)`,
      slug: clonedSlug,
      description: source.description,
      department: source.department,
      role: source.role,
      objective: source.objective,
      responsibilities: [...source.responsibilities],
      systemPrompt:
        activePrompt?.systemPrompt ??
        `System Prompt nhân bản từ ${source.name}.`,
      modelProvider: source.modelProvider,
      modelName: source.modelName,
      modelParams: source.modelParams,
      inputSchemaKey: source.inputSchemaKey,
      outputSchemaKey: source.outputSchemaKey,
      knowledgeSourceIds: [...source.knowledgeSourceIds],
      allowedTools: [...source.allowedTools],
      permissions: [...source.permissions],
      evaluationCriteria: [...source.evaluationCriteria],
      maxExecutionTimeMs: source.maxExecutionTimeMs,
      maxTokenBudget: source.maxTokenBudget,
      maxCostBudgetUsd: source.maxCostBudgetUsd,
      createdByUserId: actor.userId,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "agent.cloned",
      resourceType: "ai_agent",
      resourceId: created.agent.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { sourceAgentId: source.id, newSlug: clonedSlug },
    });

    return created;
  }

  async updateAgent(
    actor: UserActor,
    workspaceId: string,
    agentId: string,
    input: UpdateAgentInput,
    correlationId: string,
  ) {
    if (Object.keys(input).length === 0) {
      throw new ValidationError("Cần cung cấp ít nhất một trường để cập nhật.");
    }

    if (input.allowedTools) {
      const registry = createDefaultToolRegistry();
      for (const toolName of input.allowedTools) {
        if (!registry.get(toolName)) {
          throw new ValidationError(
            `Tool '${toolName}' không tồn tại trong Tool Registry.`,
          );
        }
      }
    }

    if (input.knowledgeSourceIds) {
      await this.assertKnowledgeSourcesOwnedByWorkspace(
        workspaceId,
        input.knowledgeSourceIds,
      );
    }

    const updated = await this.repo.updateAgent(workspaceId, agentId, input);
    if (!updated) {
      throw new NotFoundError("Không tìm thấy AI Agent trong workspace này.");
    }

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "agent.updated",
      resourceType: "ai_agent",
      resourceId: agentId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { updatedFields: Object.keys(input) },
    });

    return updated;
  }

  async createPromptVersion(
    actor: UserActor,
    workspaceId: string,
    agentId: string,
    input: CreateAgentPromptInput,
    correlationId: string,
  ) {
    const agent = await this.repo.findAgentById(workspaceId, agentId);
    if (!agent) {
      throw new NotFoundError("Không tìm thấy AI Agent.");
    }

    const prompt = await this.repo.createPromptVersion({
      workspaceId,
      agentId,
      systemPrompt: input.systemPrompt,
      changelog: input.changelog,
      activate: input.activate,
      createdByUserId: actor.userId,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "agent_prompt.created",
      resourceType: "agent_prompt",
      resourceId: prompt.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        agentId,
        version: prompt.version,
        activated: prompt.isActive,
      },
    });

    return prompt;
  }

  async executeAgent(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    workspaceName?: string;
    workspaceTimezone?: string;
    agentId: string;
    input: ExecuteAgentInput;
    correlationId: string;
    externalSignal?: AbortSignal;
  }) {
    if (!hasPermission(params.actorPermissions, "agents:execute")) {
      throw new ForbiddenError(
        "Thiếu quyền 'agents:execute' để thực thi AI Agent.",
      );
    }

    const hasModelOverride =
      params.input.overrideProvider !== undefined ||
      params.input.overrideModelName !== undefined;
    if (
      hasModelOverride &&
      (params.actor.type !== "user" ||
        !hasPermission(params.actorPermissions, "agents:manage"))
    ) {
      throw new ForbiddenError(
        "Chỉ quản trị viên có quyền 'agents:manage' mới được phép ghi đè provider hoặc model khi thực thi.",
      );
    }

    const agent = await this.repo.findAgentById(
      params.workspaceId,
      params.agentId,
    );
    if (!agent) {
      throw new NotFoundError("Không tìm thấy AI Agent trong workspace này.");
    }
    if (agent.status !== "active") {
      throw new ValidationError(
        `AI Agent '${agent.name}' đang ở trạng thái '${agent.status}', không thể thực thi.`,
      );
    }

    const targetVersion = params.input.promptVersion ?? agent.activePromptVersion;
    const promptRecord = await this.repo.findPromptVersion(
      params.workspaceId,
      agent.id,
      targetVersion,
    );
    if (!promptRecord) {
      throw new NotFoundError(
        `Không tìm thấy System Prompt phiên bản v${targetVersion} cho Agent này.`,
      );
    }

    const providerName = (params.input.overrideProvider ??
      agent.modelProvider) as AIProviderName;
    const modelName = params.input.overrideModelName ?? agent.modelName;

    let decryptedKey: string | null = null;
    let baseUrl: string | null = null;

    if (providerName !== "mock") {
      const providerConfig = await this.repo.findProviderWithSecret(
        params.workspaceId,
        providerName,
      );
      if (providerConfig) {
        if (providerConfig.status !== "active") {
          throw new ValidationError(
            `Nhà cung cấp AI '${providerName}' đang bị tắt trong workspace.`,
          );
        }
        baseUrl = providerConfig.baseUrl;
        if (providerConfig.encryptedApiKey) {
          const env = getEnv();
          decryptedKey = decryptSecret(
            providerConfig.encryptedApiKey,
            env.ENCRYPTION_MASTER_KEY,
          );
        }
      }
    }

    const modelProvider: AIModelProvider = this.providerFactory({
      provider: providerName,
      apiKey: decryptedKey,
      baseUrl,
    });

    // Automatic Business Profile & Knowledge Base Grounding (RBAC-checked)
    let combinedContext = params.input.context?.trim() ?? "";
    const canReadKnowledge =
      hasPermission(params.actorPermissions, "knowledge:read") &&
      (agent.permissions.includes("*") ||
        agent.permissions.includes("knowledge:read"));

    let searchKnowledgeCallback:
      | ((
        query: string,
        limit?: number,
      ) => Promise<
        Array<{ documentTitle: string; content: string; score: number }>
      >)
      | undefined;

    const kbSvc =
      canReadKnowledge && (this.knowledgeService || this.knowledgeRepo)
        ? this.getKnowledgeService()
        : null;
    if (kbSvc) {
      const queryText =
        typeof params.input.input.prompt === "string"
          ? params.input.input.prompt
          : "";
      const grounding = await kbSvc.buildAgentGroundingContext({
        workspaceId: params.workspaceId,
        query: queryText,
        knowledgeSourceIds: agent.knowledgeSourceIds ?? [],
      });
      if (grounding.text) {
        combinedContext = combinedContext
          ? `${grounding.text}\n\n=== NGỮ CẢNH BỔ SUNG TỪ NGƯỜI DÙNG ===\n${combinedContext}`
          : grounding.text;
      }

      searchKnowledgeCallback = async (q: string, limit = 5) => {
        const hits = await kbSvc.searchKnowledge(params.workspaceId, {
          query: q,
          knowledgeBaseIds:
            agent.knowledgeSourceIds && agent.knowledgeSourceIds.length > 0
              ? [...agent.knowledgeSourceIds]
              : undefined,
          limit,
        });
        return hits.map((h) => ({
          documentTitle: h.documentTitle,
          content: h.content,
          score: h.score,
        }));
      };
    }

    const startedAt = new Date();
    const result = await this.executor.execute({
      agent: {
        id: agent.id,
        workspaceId: params.workspaceId,
        workspaceName: params.workspaceName,
        workspaceTimezone: params.workspaceTimezone,
        name: agent.name,
        role: agent.role,
        objective: agent.objective,
        systemPrompt: promptRecord.systemPrompt,
        promptVersion: promptRecord.version,
        modelProvider: providerName,
        modelName,
        temperature: agent.modelParams?.temperature,
        maxOutputTokens: agent.modelParams?.maxOutputTokens,
        topP: agent.modelParams?.topP,
        inputSchemaKey: agent.inputSchemaKey,
        outputSchemaKey: agent.outputSchemaKey,
        allowedTools: agent.allowedTools,
        agentPermissions: agent.permissions,
        maxExecutionTimeMs: agent.maxExecutionTimeMs,
        maxTokenBudget: agent.maxTokenBudget,
        maxCostBudgetUsd: agent.maxCostBudgetUsd,
      },
      provider: modelProvider,
      inputPayload: params.input.input,
      contextText: combinedContext || undefined,
      actorPermissions: params.actorPermissions,
      externalSignal: params.externalSignal,
      searchKnowledge: searchKnowledgeCallback,
    });

    const completedAt = new Date();

    const safeInputPayload = (redactSensitiveData(params.input.input) ??
      {}) as Record<string, unknown>;
    const safeContextSummary = combinedContext
      ? scrubSensitiveString(combinedContext.slice(0, 300))
      : null;
    const safeOutputPayload = result.outputPayload
      ? (redactSensitiveData(result.outputPayload) as Record<string, unknown>)
      : null;
    const safeDecisionSummary = result.decisionSummary
      ? scrubSensitiveString(result.decisionSummary)
      : null;
    const safeErrorMessage = result.errorMessage
      ? scrubSensitiveString(result.errorMessage)
      : null;

    const savedExecution = await this.repo.saveExecutionWithSteps({
      workspaceId: params.workspaceId,
      agentId: agent.id,
      promptVersion: promptRecord.version,
      triggeredByType: params.actor.type === "user" ? "user" : "service",
      triggeredById:
        params.actor.type === "user"
          ? params.actor.userId
          : params.actor.serviceAccountId,
      correlationId: params.correlationId,
      provider: providerName,
      modelName,
      status: result.status,
      inputPayload: safeInputPayload,
      contextSummary: safeContextSummary,
      outputPayload: safeOutputPayload,
      decisionSummary: safeDecisionSummary,
      promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens,
      totalTokens: result.usage.totalTokens,
      estimatedCostUsd: result.estimatedCostUsd,
      durationMs: result.durationMs,
      errorCode: result.errorCode,
      errorMessage: safeErrorMessage,
      startedAt,
      completedAt,
      steps: result.steps,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId:
        params.actor.type === "user"
          ? params.actor.userId
          : params.actor.serviceAccountId,
      action: "agent.executed",
      resourceType: "agent_execution",
      resourceId: savedExecution.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: {
        agentSlug: agent.slug,
        promptVersion: promptRecord.version,
        provider: providerName,
        modelName,
        status: result.status,
        totalTokens: result.usage.totalTokens,
        estimatedCostUsd: result.estimatedCostUsd,
      },
    });

    return {
      execution: savedExecution,
      steps: result.steps,
    };
  }

  async listExecutions(
    workspaceId: string,
    params: { limit: number; offset: number; agentId?: string },
  ) {
    return this.repo.listExecutions(workspaceId, params);
  }

  async getExecutionDetail(workspaceId: string, executionId: string) {
    const detail = await this.repo.findExecutionDetail(workspaceId, executionId);
    if (!detail) {
      throw new NotFoundError("Không tìm thấy lịch sử thực thi AI Agent.");
    }
    return detail;
  }

  async evaluateExecution(
    actor: UserActor,
    workspaceId: string,
    executionId: string,
    input: EvaluateExecutionInput,
    correlationId: string,
  ) {
    const existing = await this.repo.findExecutionDetail(
      workspaceId,
      executionId,
    );
    if (!existing) {
      throw new NotFoundError("Không tìm thấy lượt thực thi để đánh giá.");
    }

    const evaluation = await this.repo.createEvaluation({
      workspaceId,
      executionId,
      evaluatorType: "human",
      evaluatorId: actor.userId,
      score: input.score,
      verdict: input.verdict,
      feedback: scrubSensitiveString(input.feedback),
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "agent_execution.evaluated",
      resourceType: "agent_evaluation",
      resourceId: evaluation.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        executionId,
        score: input.score,
        verdict: input.verdict,
      },
    });

    return evaluation;
  }

  async getOverviewMetrics(workspaceId: string) {
    return this.repo.getAgentOverviewMetrics(workspaceId);
  }
}
