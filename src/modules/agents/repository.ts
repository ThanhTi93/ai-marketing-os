import "server-only";
import crypto from "crypto";
import { and, count, desc, eq, gte, max, sql } from "drizzle-orm";
import type { ExecutionStepRecord } from "@/core/agent-engine/executor";
import { getDb, type Database } from "@/database";
import {
  agentEvaluations,
  agentExecutions,
  agentExecutionSteps,
  agentPrompts,
  aiAgents,
  aiProviders,
  type AgentModelParams,
} from "@/database/schema";

export interface SafeAIProviderRecord {
  id: string;
  workspaceId: string;
  provider: string;
  displayName: string;
  hasApiKey: boolean;
  keyHint: string | null;
  baseUrl: string | null;
  defaultModel: string;
  status: string;
  lastCheckedAt: Date | null;
  updatedAt: Date;
}

export class AgentRepository {
  constructor(private readonly db: Database = getDb()) {}

  async listProviders(workspaceId: string): Promise<SafeAIProviderRecord[]> {
    const rows = await this.db
      .select({
        id: aiProviders.id,
        workspaceId: aiProviders.workspaceId,
        provider: aiProviders.provider,
        displayName: aiProviders.displayName,
        encryptedApiKey: aiProviders.encryptedApiKey,
        keyHint: aiProviders.keyHint,
        baseUrl: aiProviders.baseUrl,
        defaultModel: aiProviders.defaultModel,
        status: aiProviders.status,
        lastCheckedAt: aiProviders.lastCheckedAt,
        updatedAt: aiProviders.updatedAt,
      })
      .from(aiProviders)
      .where(eq(aiProviders.workspaceId, workspaceId))
      .orderBy(aiProviders.provider);

    return rows.map(({ encryptedApiKey, ...rest }) => ({
      ...rest,
      hasApiKey: Boolean(encryptedApiKey),
    }));
  }

  async findProviderWithSecret(workspaceId: string, provider: string) {
    const [row] = await this.db
      .select()
      .from(aiProviders)
      .where(
        and(
          eq(aiProviders.workspaceId, workspaceId),
          eq(aiProviders.provider, provider),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async upsertProvider(params: {
    workspaceId: string;
    provider: string;
    displayName: string;
    encryptedApiKey?: string | null;
    keyHint?: string | null;
    baseUrl: string | null;
    defaultModel: string;
    status: string;
  }): Promise<SafeAIProviderRecord> {
    const now = new Date();
    const [saved] = await this.db
      .insert(aiProviders)
      .values({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        provider: params.provider,
        displayName: params.displayName,
        encryptedApiKey: params.encryptedApiKey ?? null,
        keyHint: params.keyHint ?? null,
        baseUrl: params.baseUrl,
        defaultModel: params.defaultModel,
        status: params.status,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [aiProviders.workspaceId, aiProviders.provider],
        set: {
          displayName: params.displayName,
          ...(params.encryptedApiKey !== undefined
            ? {
                encryptedApiKey: params.encryptedApiKey,
                keyHint: params.keyHint ?? null,
              }
            : {}),
          baseUrl: params.baseUrl,
          defaultModel: params.defaultModel,
          status: params.status,
          updatedAt: now,
        },
      })
      .returning();

    return {
      id: saved!.id,
      workspaceId: saved!.workspaceId,
      provider: saved!.provider,
      displayName: saved!.displayName,
      hasApiKey: Boolean(saved!.encryptedApiKey),
      keyHint: saved!.keyHint,
      baseUrl: saved!.baseUrl,
      defaultModel: saved!.defaultModel,
      status: saved!.status,
      lastCheckedAt: saved!.lastCheckedAt,
      updatedAt: saved!.updatedAt,
    };
  }

  async listAgents(workspaceId: string) {
    return this.db
      .select()
      .from(aiAgents)
      .where(eq(aiAgents.workspaceId, workspaceId))
      .orderBy(desc(aiAgents.createdAt));
  }

  async findAgentById(workspaceId: string, agentId: string) {
    const [agent] = await this.db
      .select()
      .from(aiAgents)
      .where(
        and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)),
      )
      .limit(1);
    return agent ?? null;
  }

  async findAgentBySlug(workspaceId: string, slug: string) {
    const [agent] = await this.db
      .select()
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.slug, slug)))
      .limit(1);
    return agent ?? null;
  }

  async createAgentWithInitialPrompt(params: {
    workspaceId: string;
    name: string;
    slug: string;
    description: string;
    department: string;
    role: string;
    objective: string;
    responsibilities: string[];
    systemPrompt: string;
    modelProvider: string;
    modelName: string;
    modelParams: AgentModelParams;
    inputSchemaKey: string;
    outputSchemaKey: string;
    knowledgeSourceIds?: string[];
    allowedTools: string[];
    permissions: string[];
    evaluationCriteria?: Array<{ key: string; label: string; weight: number }>;
    maxExecutionTimeMs: number;
    maxTokenBudget: number;
    maxCostBudgetUsd: number;
    createdByUserId: string | null;
  }) {
    const agentId = crypto.randomUUID();
    const now = new Date();

    return this.db.transaction(async (tx) => {
      const [agent] = await tx
        .insert(aiAgents)
        .values({
          id: agentId,
          workspaceId: params.workspaceId,
          name: params.name,
          slug: params.slug,
          description: params.description,
          department: params.department,
          role: params.role,
          objective: params.objective,
          responsibilities: params.responsibilities,
          activePromptVersion: 1,
          modelProvider: params.modelProvider,
          modelName: params.modelName,
          modelParams: params.modelParams,
          inputSchemaKey: params.inputSchemaKey,
          outputSchemaKey: params.outputSchemaKey,
          knowledgeSourceIds: params.knowledgeSourceIds ?? [],
          allowedTools: params.allowedTools,
          permissions: params.permissions,
          evaluationCriteria: params.evaluationCriteria ?? [],
          maxExecutionTimeMs: params.maxExecutionTimeMs,
          maxTokenBudget: params.maxTokenBudget,
          maxCostBudgetUsd: params.maxCostBudgetUsd,
          status: "active",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [prompt] = await tx
        .insert(agentPrompts)
        .values({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          agentId,
          version: 1,
          systemPrompt: params.systemPrompt,
          changelog: "Phiên bản System Prompt khởi tạo",
          isActive: true,
          createdByUserId: params.createdByUserId,
          createdAt: now,
        })
        .returning();

      return { agent: agent!, prompt: prompt! };
    });
  }

  async updateAgent(
    workspaceId: string,
    agentId: string,
    patch: Partial<{
      name: string;
      description: string;
      department: string;
      role: string;
      objective: string;
      modelProvider: string;
      modelName: string;
      modelParams: AgentModelParams;
      inputSchemaKey: string;
      outputSchemaKey: string;
      knowledgeSourceIds: string[];
      allowedTools: string[];
      permissions: string[];
      maxExecutionTimeMs: number;
      maxTokenBudget: number;
      maxCostBudgetUsd: number;
      status: string;
    }>,
  ) {
    const [updated] = await this.db
      .update(aiAgents)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(
        and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)),
      )
      .returning();
    return updated ?? null;
  }

  async listPrompts(workspaceId: string, agentId: string) {
    return this.db
      .select()
      .from(agentPrompts)
      .where(
        and(
          eq(agentPrompts.workspaceId, workspaceId),
          eq(agentPrompts.agentId, agentId),
        ),
      )
      .orderBy(desc(agentPrompts.version));
  }

  async findPromptVersion(
    workspaceId: string,
    agentId: string,
    version: number,
  ) {
    const [prompt] = await this.db
      .select()
      .from(agentPrompts)
      .where(
        and(
          eq(agentPrompts.workspaceId, workspaceId),
          eq(agentPrompts.agentId, agentId),
          eq(agentPrompts.version, version),
        ),
      )
      .limit(1);
    return prompt ?? null;
  }

  async createPromptVersion(params: {
    workspaceId: string;
    agentId: string;
    systemPrompt: string;
    changelog: string;
    activate: boolean;
    createdByUserId: string | null;
  }) {
    return this.db.transaction(async (tx) => {
      // Lock agent row to safely increment prompt version
      await tx
        .select({ id: aiAgents.id })
        .from(aiAgents)
        .where(
          and(
            eq(aiAgents.workspaceId, params.workspaceId),
            eq(aiAgents.id, params.agentId),
          ),
        )
        .for("update");

      const [maxRow] = await tx
        .select({ maxVersion: max(agentPrompts.version) })
        .from(agentPrompts)
        .where(
          and(
            eq(agentPrompts.workspaceId, params.workspaceId),
            eq(agentPrompts.agentId, params.agentId),
          ),
        );

      const nextVersion = Number(maxRow?.maxVersion ?? 0) + 1;

      if (params.activate) {
        await tx
          .update(agentPrompts)
          .set({ isActive: false })
          .where(
            and(
              eq(agentPrompts.workspaceId, params.workspaceId),
              eq(agentPrompts.agentId, params.agentId),
            ),
          );

        await tx
          .update(aiAgents)
          .set({
            activePromptVersion: nextVersion,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(aiAgents.workspaceId, params.workspaceId),
              eq(aiAgents.id, params.agentId),
            ),
          );
      }

      const [created] = await tx
        .insert(agentPrompts)
        .values({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          agentId: params.agentId,
          version: nextVersion,
          systemPrompt: params.systemPrompt,
          changelog: params.changelog,
          isActive: params.activate,
          createdByUserId: params.createdByUserId,
        })
        .returning();

      return created!;
    });
  }

  async saveExecutionWithSteps(params: {
    workspaceId: string;
    agentId: string;
    promptVersion: number;
    triggeredByType: "user" | "service" | "system";
    triggeredById: string;
    correlationId: string | null;
    provider: string;
    modelName: string;
    status: string;
    inputPayload: Record<string, unknown>;
    contextSummary: string | null;
    outputPayload: Record<string, unknown> | null;
    decisionSummary: string | null;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
    durationMs: number;
    errorCode: string | null;
    errorMessage: string | null;
    startedAt: Date;
    completedAt: Date;
    steps: ExecutionStepRecord[];
  }) {
    const executionId = crypto.randomUUID();

    return this.db.transaction(async (tx) => {
      const [execution] = await tx
        .insert(agentExecutions)
        .values({
          id: executionId,
          workspaceId: params.workspaceId,
          agentId: params.agentId,
          promptVersion: params.promptVersion,
          triggeredByType: params.triggeredByType,
          triggeredById: params.triggeredById,
          correlationId: params.correlationId,
          provider: params.provider,
          modelName: params.modelName,
          status: params.status,
          inputPayload: params.inputPayload,
          contextSummary: params.contextSummary,
          outputPayload: params.outputPayload,
          decisionSummary: params.decisionSummary,
          promptTokens: params.promptTokens,
          completionTokens: params.completionTokens,
          totalTokens: params.totalTokens,
          estimatedCostUsd: params.estimatedCostUsd,
          durationMs: params.durationMs,
          errorCode: params.errorCode,
          errorMessage: params.errorMessage,
          startedAt: params.startedAt,
          completedAt: params.completedAt,
        })
        .returning();

      if (params.steps.length > 0) {
        await tx.insert(agentExecutionSteps).values(
          params.steps.map((s) => ({
            id: crypto.randomUUID(),
            workspaceId: params.workspaceId,
            executionId,
            stepOrder: s.stepOrder,
            stepType: s.stepType,
            toolName: s.toolName ?? null,
            status: s.status,
            summary: s.summary,
            inputPreview: s.inputPreview ?? null,
            outputPreview: s.outputPreview ?? null,
            durationMs: s.durationMs,
          })),
        );
      }

      return execution!;
    });
  }

  async listExecutions(
    workspaceId: string,
    params: { limit: number; offset: number; agentId?: string },
  ) {
    const whereClause = params.agentId
      ? and(
          eq(agentExecutions.workspaceId, workspaceId),
          eq(agentExecutions.agentId, params.agentId),
        )
      : eq(agentExecutions.workspaceId, workspaceId);

    const [items, [agg]] = await Promise.all([
      this.db
        .select({
          id: agentExecutions.id,
          agentId: agentExecutions.agentId,
          agentName: aiAgents.name,
          agentSlug: aiAgents.slug,
          promptVersion: agentExecutions.promptVersion,
          triggeredByType: agentExecutions.triggeredByType,
          provider: agentExecutions.provider,
          modelName: agentExecutions.modelName,
          status: agentExecutions.status,
          decisionSummary: agentExecutions.decisionSummary,
          promptTokens: agentExecutions.promptTokens,
          completionTokens: agentExecutions.completionTokens,
          totalTokens: agentExecutions.totalTokens,
          estimatedCostUsd: agentExecutions.estimatedCostUsd,
          durationMs: agentExecutions.durationMs,
          errorCode: agentExecutions.errorCode,
          errorMessage: agentExecutions.errorMessage,
          correlationId: agentExecutions.correlationId,
          createdAt: agentExecutions.createdAt,
        })
        .from(agentExecutions)
        .innerJoin(aiAgents, eq(agentExecutions.agentId, aiAgents.id))
        .where(whereClause)
        .orderBy(desc(agentExecutions.createdAt))
        .limit(params.limit)
        .offset(params.offset),
      this.db
        .select({
          total: count(),
          totalTokens: sql<number>`coalesce(sum(${agentExecutions.totalTokens}), 0)`,
          totalCostUsd: sql<number>`coalesce(sum(${agentExecutions.estimatedCostUsd}), 0)`,
        })
        .from(agentExecutions)
        .where(whereClause),
    ]);

    return {
      items,
      total: Number(agg?.total ?? 0),
      totalTokens: Number(agg?.totalTokens ?? 0),
      totalCostUsd: Number(Number(agg?.totalCostUsd ?? 0).toFixed(6)),
    };
  }

  async findExecutionDetail(workspaceId: string, executionId: string) {
    const [execution] = await this.db
      .select()
      .from(agentExecutions)
      .where(
        and(
          eq(agentExecutions.workspaceId, workspaceId),
          eq(agentExecutions.id, executionId),
        ),
      )
      .limit(1);

    if (!execution) return null;

    const [steps, evaluations] = await Promise.all([
      this.db
        .select()
        .from(agentExecutionSteps)
        .where(
          and(
            eq(agentExecutionSteps.workspaceId, workspaceId),
            eq(agentExecutionSteps.executionId, executionId),
          ),
        )
        .orderBy(agentExecutionSteps.stepOrder),
      this.db
        .select()
        .from(agentEvaluations)
        .where(
          and(
            eq(agentEvaluations.workspaceId, workspaceId),
            eq(agentEvaluations.executionId, executionId),
          ),
        )
        .orderBy(desc(agentEvaluations.createdAt)),
    ]);

    return { execution, steps, evaluations };
  }

  async createEvaluation(params: {
    workspaceId: string;
    executionId: string;
    evaluatorType: "human" | "agent";
    evaluatorId: string;
    score: number;
    verdict: string;
    feedback: string;
  }) {
    const [created] = await this.db
      .insert(agentEvaluations)
      .values({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        executionId: params.executionId,
        evaluatorType: params.evaluatorType,
        evaluatorId: params.evaluatorId,
        score: params.score,
        verdict: params.verdict,
        feedback: params.feedback,
      })
      .returning();
    return created!;
  }

  async getAgentOverviewMetrics(workspaceId: string) {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [[agentsRow], [exec24hRow]] = await Promise.all([
      this.db
        .select({
          total: count(),
          active: sql<number>`count(*) filter (where ${aiAgents.status} = 'active')`,
        })
        .from(aiAgents)
        .where(eq(aiAgents.workspaceId, workspaceId)),
      this.db
        .select({
          runsLast24h: count(),
          tokensLast24h: sql<number>`coalesce(sum(${agentExecutions.totalTokens}), 0)`,
          costLast24hUsd: sql<number>`coalesce(sum(${agentExecutions.estimatedCostUsd}), 0)`,
        })
        .from(agentExecutions)
        .where(
          and(
            eq(agentExecutions.workspaceId, workspaceId),
            gte(agentExecutions.createdAt, since24h),
          ),
        ),
    ]);

    return {
      totalAgents: Number(agentsRow?.total ?? 0),
      activeAgents: Number(agentsRow?.active ?? 0),
      runsLast24h: Number(exec24hRow?.runsLast24h ?? 0),
      tokensLast24h: Number(exec24hRow?.tokensLast24h ?? 0),
      costLast24hUsd: Number(Number(exec24hRow?.costLast24hUsd ?? 0).toFixed(6)),
    };
  }
}
