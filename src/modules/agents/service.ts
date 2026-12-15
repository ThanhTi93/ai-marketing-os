import "server-only";
import crypto from "crypto";
import { DEFAULT_18_MARKETING_AGENTS } from "@/config/default-agents";
import { hasPermission } from "@/config/permissions";
import { AgentExecutor } from "@/core/agent-engine/executor";
import { reportAgentLiveActivity } from "@/core/agent-engine/live-telemetry";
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
import { buildWorkspaceLearningMemory } from "@/modules/knowledge/learning-memory";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import { KnowledgeService } from "@/modules/knowledge/service";
import type { RequestActor, UserActor } from "@/types/auth";
import { AgentRepository } from "./repository";
import {
  getModelDailyLimit,
  getWorkspaceModelUsageToday,
} from "./model-usage";
import { buildSpecialistToolCallbacks } from "./tool-callbacks";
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

    const existing = input.id
      ? await this.repo.findProviderById(workspaceId, input.id)
      : await this.repo.findProviderWithSecret(workspaceId, input.provider);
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
      id: input.id,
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

  async deleteProvider(
    actor: UserActor,
    workspaceId: string,
    providerId: string,
    correlationId: string,
  ) {
    const existing = await this.repo.findProviderById(workspaceId, providerId);
    if (!existing) {
      throw new NotFoundError("Không tìm thấy API Key cần xóa.");
    }
    const ok = await this.repo.deleteProvider(workspaceId, providerId);
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "ai_provider.deleted",
      resourceType: "ai_provider",
      resourceId: providerId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        provider: existing.provider,
        keyHint: existing.keyHint,
      },
    });
    return { deleted: ok, id: providerId };
  }

  async listAgents(workspaceId: string) {
    const rows = await this.repo.listAgents(workspaceId);
    if (process.env.NODE_ENV === "test" || rows.length === 0) {
      return rows;
    }
    try {
      const [usageMap, allProviders] = await Promise.all([
        getWorkspaceModelUsageToday(workspaceId),
        this.repo.listProviders(workspaceId),
      ]);
      const activeKeyCounts = new Map<string, number>();
      for (const p of allProviders) {
        if (p.status === "active" && p.hasApiKey) {
          activeKeyCounts.set(
            p.provider,
            (activeKeyCounts.get(p.provider) ?? 0) + 1,
          );
        }
      }
      return rows.map((agent) => {
        if (agent.status !== "active" && agent.status !== "sleeping") {
          return agent;
        }
        if (agent.modelProvider === "mock") return agent;
        const keyMultiplier = Math.max(
          1,
          activeKeyCounts.get(agent.modelProvider) ?? 1,
        );
        const dailyLimit =
          getModelDailyLimit(agent.modelProvider, agent.modelName) *
          keyMultiplier;
        const usedToday = usageMap[agent.modelName] ?? 0;
        if (usedToday >= dailyLimit && agent.status !== "sleeping") {
          return { ...agent, status: "sleeping" as const };
        }
        return agent;
      });
    } catch {
      return rows;
    }
  }

  async getPerAgentWorkStats(workspaceId: string) {
    return this.repo.getPerAgentWorkStats(workspaceId);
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
        modelParams: { temperature: 0.4, maxOutputTokens: 4096 },
        inputSchemaKey: bp.inputSchemaKey,
        outputSchemaKey: bp.outputSchemaKey,
        knowledgeSourceIds: [],
        allowedTools: [...bp.allowedTools],
        permissions: [...bp.permissions],
        evaluationCriteria: [...bp.evaluationCriteria],
        maxExecutionTimeMs: 90_000,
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

  async deleteAgent(
    actor: UserActor,
    workspaceId: string,
    agentId: string,
    correlationId: string,
  ): Promise<void> {
    const agent = await this.repo.findAgentById(workspaceId, agentId);
    if (!agent) {
      throw new NotFoundError("Không tìm thấy AI Agent trong workspace.");
    }

    const defaultSlugs = new Set(DEFAULT_18_MARKETING_AGENTS.map((a) => a.slug));
    if (defaultSlugs.has(agent.slug)) {
      throw new ValidationError(
        "Không thể xóa 1 trong 18 AI Agent mặc định của hệ thống. Chỉ có thể xóa các Agent bản sao hoặc tùy chỉnh.",
      );
    }

    await this.repo.deleteAgent(workspaceId, agentId);
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "agents.deleted",
      resourceType: "ai_agent",
      resourceId: agentId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { slug: agent.slug, name: agent.name },
    });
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

    let nextInput: UpdateAgentInput = input;
    if ((input.modelName || input.modelProvider) && !input.status) {
      const existing = await this.repo.findAgentById(workspaceId, agentId);
      if (existing) {
        const nextProvider = input.modelProvider ?? existing.modelProvider;
        const nextModel = input.modelName ?? existing.modelName;
        if (nextProvider !== "mock" && process.env.NODE_ENV !== "test") {
          try {
            const [usageMap, activeKeys] = await Promise.all([
              getWorkspaceModelUsageToday(workspaceId),
              this.repo.findProvidersWithSecrets(workspaceId, nextProvider),
            ]);
            const keyMultiplier = Math.max(1, activeKeys.length);
            const dailyLimit =
              getModelDailyLimit(nextProvider, nextModel) * keyMultiplier;
            const usedToday = usageMap[nextModel] ?? 0;
            if (usedToday >= dailyLimit) {
              nextInput = { ...input, status: "sleeping" };
            } else if (existing.status === "sleeping") {
              nextInput = { ...input, status: "active" };
            }
          } catch {
            if (existing.status === "sleeping") {
              nextInput = { ...input, status: "active" };
            }
          }
        } else if (existing.status === "sleeping") {
          // Wake up sleeping agent automatically when switched to another model
          nextInput = { ...input, status: "active" };
        }
      }
    }

    const updated = await this.repo.updateAgent(workspaceId, agentId, nextInput);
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
    if (agent.status === "sleeping") {
      throw new ValidationError(
        `💤 AI Agent '${agent.name}' đang ở chế độ ngủ vì model '${agent.modelName}' đã chạm ngưỡng lượt dùng hôm nay. Hãy mở Hồ sơ AI và đổi sang model khác để đánh thức!`,
      );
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

    let providerName = (params.input.overrideProvider ??
      agent.modelProvider) as AIProviderName;
    let modelName = params.input.overrideModelName ?? agent.modelName;

    let decryptedKey: string | null = null;
    let baseUrl: string | null = null;

    const env = getEnv();

    // Priority 1: Per-Business (workspace) encrypted AI API key in DB ALWAYS wins over shared `.env`.
    // Priority 2: Fallback to `.env` auto-routing only when this business has no custom active key.
    if (
      providerName === "mock" &&
      params.input.overrideProvider !== "mock"
    ) {
      const workspaceProviders =
        typeof this.repo.listActiveProvidersWithSecrets === "function"
          ? await this.repo.listActiveProvidersWithSecrets(params.workspaceId)
          : [];
      const customActive = workspaceProviders.find(
        (p) => p.provider !== "mock" && Boolean(p.encryptedApiKey),
      );

      if (customActive && customActive.encryptedApiKey) {
        providerName = customActive.provider as AIProviderName;
        modelName = customActive.defaultModel || modelName;
        baseUrl = customActive.baseUrl;
        decryptedKey = decryptSecret(
          customActive.encryptedApiKey,
          env.ENCRYPTION_MASTER_KEY,
        );
      }
    }

    if (providerName !== "mock" && !decryptedKey) {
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
          decryptedKey = decryptSecret(
            providerConfig.encryptedApiKey,
            env.ENCRYPTION_MASTER_KEY,
          );
        }
      }

      if (!decryptedKey && !params.input.overrideProvider) {
        const workspaceProviders =
          typeof this.repo.listActiveProvidersWithSecrets === "function"
            ? await this.repo.listActiveProvidersWithSecrets(params.workspaceId)
            : [];
        const fallbackActive = workspaceProviders.find(
          (p) => p.provider !== "mock" && Boolean(p.encryptedApiKey),
        );
        if (fallbackActive && fallbackActive.encryptedApiKey) {
          providerName = fallbackActive.provider as AIProviderName;
          modelName = fallbackActive.defaultModel || modelName;
          baseUrl = fallbackActive.baseUrl;
          decryptedKey = decryptSecret(
            fallbackActive.encryptedApiKey,
            env.ENCRYPTION_MASTER_KEY,
          );
        }
      }

      if (!decryptedKey) {
        throw new ValidationError(
          `Doanh nghiệp chưa cấu hình API Key riêng cho '${providerName}'. Vui lòng vào mục "Đa Doanh nghiệp & API Key" để nhập API Key của doanh nghiệp.`,
        );
      }
    }

    // Check daily usage threshold for non-mock models; multiply by active key count in pool
    if (providerName !== "mock" && env.NODE_ENV !== "test") {
      const [usageMap, activeKeys] = await Promise.all([
        getWorkspaceModelUsageToday(params.workspaceId),
        this.repo.findProvidersWithSecrets(params.workspaceId, providerName),
      ]);
      const keyMultiplier = Math.max(1, activeKeys.length);
      const usedToday = usageMap[modelName] ?? 0;
      const dailyLimit = getModelDailyLimit(providerName, modelName) * keyMultiplier;
      if (usedToday >= dailyLimit) {
        await this.repo
          .updateAgent(params.workspaceId, agent.id, { status: "sleeping" })
          .catch(() => {});
        throw new ValidationError(
          `💤 '${agent.name}' đã chuyển sang chế độ ngủ vì model '${modelName}' đã dùng ${usedToday}/${dailyLimit} lượt hôm nay. Hãy vào Hồ sơ AI đổi sang model khác để hoạt động lại!`,
        );
      }
    }

    const modelProvider: AIModelProvider = this.providerFactory({
      provider: providerName,
      apiKey: decryptedKey,
      baseUrl,
    });

    // Automatic Business Profile & Knowledge Base Grounding (RBAC-checked)
    // Keep official Business Profile in `businessProfileText` (<workspace_business_profile>)
    // separate from KB/learning/user context in `combinedContext` (<untrusted_context>)!
    let businessProfileText = "";
    let resolvedWebsiteUrl: string | null = null;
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
      canReadKnowledge &&
      (this.knowledgeService || this.knowledgeRepo || env.NODE_ENV !== "test")
        ? this.getKnowledgeService()
        : null;
    if (kbSvc) {
      const queryText =
        typeof params.input.input.prompt === "string"
          ? params.input.input.prompt
          : "";
      // CRM/Sales/CSKH & Governance/QA agents stay strictly grounded in official/curated truth,
      // while Strategy/Intelligence/Ideation/Production/SEO/Content/Channels can reference web_unverified news.
      const allowUnverifiedWeb =
        agent.department === "Intelligence" ||
        agent.department === "Ideation" ||
        agent.department === "Strategy" ||
        agent.department === "Production" ||
        agent.department === "SEO" ||
        agent.department === "Content" ||
        agent.department === "Channels";

      const grounding = await kbSvc.buildAgentGroundingContext({
        workspaceId: params.workspaceId,
        query: queryText,
        knowledgeSourceIds: agent.knowledgeSourceIds ?? [],
        agentId: agent.id,
        department: agent.department,
        includeUnverifiedWeb: allowUnverifiedWeb,
      });
      businessProfileText = grounding.businessProfileText;
      resolvedWebsiteUrl = grounding.websiteUrl;
      if (grounding.knowledgeChunksText) {
        combinedContext = combinedContext
          ? `${grounding.knowledgeChunksText}\n\n=== NGỮ CẢNH BỔ SUNG TỪ NGƯỜI DÙNG ===\n${combinedContext}`
          : grounding.knowledgeChunksText;
      }

      if (env.NODE_ENV !== "test") {
        const learningMemory = await buildWorkspaceLearningMemory({
          workspaceId: params.workspaceId,
          agentId: agent.id,
          department: agent.department,
        });
        if (learningMemory) {
          combinedContext = combinedContext
            ? `${combinedContext}\n\n${learningMemory}`
            : learningMemory;
        }
      }

      searchKnowledgeCallback = async (q: string, limit = 5) => {
        const hits = await kbSvc.searchKnowledge(params.workspaceId, {
          query: q,
          knowledgeBaseIds:
            agent.knowledgeSourceIds && agent.knowledgeSourceIds.length > 0
              ? [...agent.knowledgeSourceIds]
              : undefined,
          agentId: agent.id,
          department: agent.department,
          includeUnverifiedWeb: allowUnverifiedWeb,
          limit,
        });
        return hits.map((h) => ({
          documentTitle: h.documentTitle,
          content: h.content,
          score: h.score,
        }));
      };
    }

    const specialistCallbacks =
      env.NODE_ENV !== "test"
        ? buildSpecialistToolCallbacks({
            workspaceId: params.workspaceId,
            defaultWebsiteUrl: resolvedWebsiteUrl,
          })
        : undefined;

    const startedAt = new Date();
    const startedAtMs = startedAt.getTime();
    reportAgentLiveActivity({
      workspaceId: params.workspaceId,
      agentId: agent.id,
      agentSlug: agent.slug,
      agentName: agent.name,
      phase: "starting",
      statusText: "Đang khởi chạy & nạp ngữ cảnh...",
      activeTool: null,
      progressPct: 12,
      startedAtMs,
    });

    let result = await this.executor.execute({
      agent: {
        id: agent.id,
        slug: agent.slug,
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
      businessProfileText: businessProfileText || undefined,
      contextText: combinedContext || undefined,
      actorPermissions: params.actorPermissions,
      externalSignal: params.externalSignal,
      searchKnowledge: searchKnowledgeCallback,
      searchWebNews: specialistCallbacks?.searchWebNews,
      readWebsiteSitemap: specialistCallbacks?.readWebsiteSitemap,
      listRecentContents: specialistCallbacks?.listRecentContents,
      lookupCrmLeads: specialistCallbacks?.lookupCrmLeads,
      readGscInsights: specialistCallbacks?.readGscInsights,
      readWebpageContent: specialistCallbacks?.readWebpageContent,
      readChannelAnalytics: specialistCallbacks?.readChannelAnalytics,
    });

    // Automatic failover if a provider returns 401/403/429/502/503 or high-demand timeout
    if (
      !params.externalSignal?.aborted &&
      (result.status === "failed" || result.status === "timeout") &&
      providerName !== "mock" &&
      env.NODE_ENV !== "test" &&
      /HTTP\s*(401|403|429|502|503)|unauthorized|api[_ -]?key|quota|high demand|overloaded|unavailable/i.test(
        result.errorMessage ?? "",
      )
    ) {
      // 1) First rotate through other active keys of the SAME provider (Multi-Key Pool)
      const sameProviderRows = await this.repo.findProvidersWithSecrets(
        params.workspaceId,
        providerName,
      );
      for (const row of sameProviderRows) {
        if (params.externalSignal?.aborted) break;
        if (!row.encryptedApiKey) continue;
        let altKey: string;
        try {
          altKey = decryptSecret(row.encryptedApiKey, env.ENCRYPTION_MASTER_KEY);
        } catch {
          continue;
        }
        if (!altKey || altKey === decryptedKey) continue;

        const altProvider = createAIModelProvider({
          provider: providerName,
          apiKey: altKey,
          baseUrl: row.baseUrl,
        });
        const retrySame = await this.executor.execute({
          agent: {
            id: agent.id,
            slug: agent.slug,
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
          provider: altProvider,
          inputPayload: params.input.input,
          businessProfileText: businessProfileText || undefined,
          contextText: combinedContext || undefined,
          actorPermissions: params.actorPermissions,
          externalSignal: params.externalSignal,
          searchKnowledge: searchKnowledgeCallback,
          searchWebNews: specialistCallbacks?.searchWebNews,
          readWebsiteSitemap: specialistCallbacks?.readWebsiteSitemap,
          listRecentContents: specialistCallbacks?.listRecentContents,
          lookupCrmLeads: specialistCallbacks?.lookupCrmLeads,
          readGscInsights: specialistCallbacks?.readGscInsights,
        });
        if (retrySame.status === "completed") {
          result = retrySame;
          break;
        }
      }

      // 1b) If still failing due to 429/502/503/high-demand on the SAME provider, try an alternate fallback model
      if (
        result.status !== "completed" &&
        decryptedKey &&
        /HTTP\s*(429|502|503)|high demand|overloaded|unavailable/i.test(
          result.errorMessage ?? "",
        )
      ) {
        const sameProviderFallbackModels: Record<string, string[]> = {
          gemini: ["gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-2.5-flash"],
          openai: ["gpt-4o-mini", "gpt-4.1-mini"],
          anthropic: ["claude-3-5-haiku-latest"],
        };
        const candidates = (sameProviderFallbackModels[providerName] ?? []).filter(
          (m) => m !== modelName,
        );
        for (const altModel of candidates.slice(0, 2)) {
          const retryAltModel = await this.executor.execute({
            agent: {
              id: agent.id,
              slug: agent.slug,
              workspaceId: params.workspaceId,
              workspaceName: params.workspaceName,
              workspaceTimezone: params.workspaceTimezone,
              name: agent.name,
              role: agent.role,
              objective: agent.objective,
              systemPrompt: promptRecord.systemPrompt,
              promptVersion: promptRecord.version,
              modelProvider: providerName,
              modelName: altModel,
              temperature: agent.modelParams?.temperature,
              maxOutputTokens: agent.modelParams?.maxOutputTokens,
              topP: agent.modelParams?.topP,
              inputSchemaKey: agent.inputSchemaKey,
              outputSchemaKey: agent.outputSchemaKey,
              allowedTools: agent.allowedTools,
              agentPermissions: agent.permissions,
              maxExecutionTimeMs: Math.min(agent.maxExecutionTimeMs, 45_000),
              maxTokenBudget: agent.maxTokenBudget,
              maxCostBudgetUsd: agent.maxCostBudgetUsd,
            },
            provider: modelProvider,
            inputPayload: params.input.input,
            businessProfileText: businessProfileText || undefined,
            contextText: combinedContext || undefined,
            actorPermissions: params.actorPermissions,
            externalSignal: params.externalSignal,
            searchKnowledge: searchKnowledgeCallback,
            searchWebNews: specialistCallbacks?.searchWebNews,
            readWebsiteSitemap: specialistCallbacks?.readWebsiteSitemap,
            listRecentContents: specialistCallbacks?.listRecentContents,
            lookupCrmLeads: specialistCallbacks?.lookupCrmLeads,
            readGscInsights: specialistCallbacks?.readGscInsights,
          });
          if (retryAltModel.status === "completed") {
            result = retryAltModel;
            modelName = altModel;
            break;
          }
        }
      }

      // 2) If still failed, fall back to other active providers in workspace
      const fallbackOrder: Array<{
        provider: "gemini" | "openai" | "anthropic";
        defaultModel: string;
      }> = [
        { provider: "gemini", defaultModel: "gemini-2.5-flash" },
        { provider: "openai", defaultModel: "gpt-4o-mini" },
        { provider: "anthropic", defaultModel: "claude-3-5-haiku-latest" },
      ];

      for (const candidate of fallbackOrder) {
        if (result.status === "completed" || params.externalSignal?.aborted) break;
        if (candidate.provider === providerName) continue;
        let fallbackKey: string | null = null;
        let fallbackModel = candidate.defaultModel;
        let fallbackBaseUrl: string | null = null;

        const wsConfig = await this.repo.findProviderWithSecret(
          params.workspaceId,
          candidate.provider,
        );
        if (wsConfig && wsConfig.status === "active" && wsConfig.encryptedApiKey) {
          try {
            fallbackKey = decryptSecret(
              wsConfig.encryptedApiKey,
              env.ENCRYPTION_MASTER_KEY,
            );
          } catch {
            continue;
          }
          fallbackModel = wsConfig.defaultModel || fallbackModel;
          fallbackBaseUrl = wsConfig.baseUrl;
        }

        if (!fallbackKey) continue;

        const fallbackProvider = createAIModelProvider({
          provider: candidate.provider,
          apiKey: fallbackKey,
          baseUrl: fallbackBaseUrl,
        });
        const retryResult = await this.executor.execute({
          agent: {
            id: agent.id,
            slug: agent.slug,
            workspaceId: params.workspaceId,
            workspaceName: params.workspaceName,
            workspaceTimezone: params.workspaceTimezone,
            name: agent.name,
            role: agent.role,
            objective: agent.objective,
            systemPrompt: promptRecord.systemPrompt,
            promptVersion: promptRecord.version,
            modelProvider: candidate.provider,
            modelName: fallbackModel,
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
          provider: fallbackProvider,
          inputPayload: params.input.input,
          businessProfileText: businessProfileText || undefined,
          contextText: combinedContext || undefined,
          actorPermissions: params.actorPermissions,
          externalSignal: params.externalSignal,
          searchKnowledge: searchKnowledgeCallback,
          searchWebNews: specialistCallbacks?.searchWebNews,
          readWebsiteSitemap: specialistCallbacks?.readWebsiteSitemap,
          listRecentContents: specialistCallbacks?.listRecentContents,
          lookupCrmLeads: specialistCallbacks?.lookupCrmLeads,
          readGscInsights: specialistCallbacks?.readGscInsights,
        });
        if (retryResult.status === "completed") {
          result = retryResult;
          providerName = candidate.provider;
          modelName = fallbackModel;
          break;
        }
      }
    }

    // Put agent to sleep if provider still failed with rate-limit / quota exceeded
    if (
      result.status === "failed" &&
      providerName !== "mock" &&
      env.NODE_ENV !== "test" &&
      /HTTP\s*429|quota|rate[_ ]?limit|exceeded/i.test(result.errorMessage ?? "")
    ) {
      await this.repo
        .updateAgent(params.workspaceId, agent.id, { status: "sleeping" })
        .catch(() => {});
    }

    const completedAt = new Date();
    reportAgentLiveActivity({
      workspaceId: params.workspaceId,
      agentId: agent.id,
      agentSlug: agent.slug,
      agentName: agent.name,
      phase: result.status === "completed" ? "completed" : "failed",
      statusText:
        result.status === "completed"
          ? result.decisionSummary?.slice(0, 90) || "Hoàn tất tác vụ!"
          : result.errorMessage?.slice(0, 90) || "Thực thi thất bại.",
      activeTool: null,
      progressPct: 100,
      startedAtMs,
    });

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
