import "server-only";
import crypto from "crypto";
import { and, count, desc, eq, gte, isNotNull } from "drizzle-orm";
import { ConflictError, NotFoundError } from "@/core/errors/app-error";
import { getDb, type Database } from "@/database";
import {
  webhookDeliveries,
  workflowDefinitions,
  workflowRuns,
  type WorkflowStepLog,
} from "@/database/schema";

const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "failed",
  "cancelled",
  "needs_manual_review",
]);

function extractPgCode(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    if ("code" in error && (error as { code?: unknown }).code) {
      return String((error as { code?: unknown }).code);
    }
    if (
      "cause" in error &&
      typeof (error as { cause?: { code?: unknown } }).cause === "object" &&
      (error as { cause?: { code?: unknown } }).cause !== null
    ) {
      return String((error as { cause?: { code?: unknown } }).cause?.code ?? "");
    }
  }
  return "";
}

export interface SafeWorkflowDefinition {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  description: string;
  workflowType: string;
  scheduleCron: string;
  timezone: string;
  n8nWorkflowId: string | null;
  n8nWebhookUrl: string | null;
  hasWebhookSecret: boolean;
  webhookSecretHint: string | null;
  isEnabled: boolean;
  maxRetries: number;
  templateFile: string | null;
  config: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

function toSafeDefinition(
  row: typeof workflowDefinitions.$inferSelect,
): SafeWorkflowDefinition {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    workflowType: row.workflowType,
    scheduleCron: row.scheduleCron,
    timezone: row.timezone,
    n8nWorkflowId: row.n8nWorkflowId,
    n8nWebhookUrl: row.n8nWebhookUrl,
    hasWebhookSecret: Boolean(row.encryptedWebhookSecret),
    webhookSecretHint: row.webhookSecretHint,
    isEnabled: row.isEnabled,
    maxRetries: row.maxRetries,
    templateFile: row.templateFile,
    config: row.config,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class AutomationRepository {
  constructor(private readonly db: Database = getDb()) {}

  async listWorkflowDefinitions(
    workspaceId: string,
  ): Promise<SafeWorkflowDefinition[]> {
    const rows = await this.db
      .select()
      .from(workflowDefinitions)
      .where(eq(workflowDefinitions.workspaceId, workspaceId))
      .orderBy(workflowDefinitions.name);
    return rows.map(toSafeDefinition);
  }

  async findWorkflowDefinitionById(workspaceId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(workflowDefinitions)
      .where(
        and(
          eq(workflowDefinitions.workspaceId, workspaceId),
          eq(workflowDefinitions.id, id),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findWorkflowDefinitionBySlug(workspaceId: string, slug: string) {
    const [row] = await this.db
      .select()
      .from(workflowDefinitions)
      .where(
        and(
          eq(workflowDefinitions.workspaceId, workspaceId),
          eq(workflowDefinitions.slug, slug),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findEnabledWorkflowWebhookSecret(workspaceId: string, slug: string) {
    const [row] = await this.db
      .select({
        id: workflowDefinitions.id,
        slug: workflowDefinitions.slug,
        encryptedWebhookSecret: workflowDefinitions.encryptedWebhookSecret,
      })
      .from(workflowDefinitions)
      .where(
        and(
          eq(workflowDefinitions.workspaceId, workspaceId),
          eq(workflowDefinitions.slug, slug),
          eq(workflowDefinitions.isEnabled, true),
          isNotNull(workflowDefinitions.encryptedWebhookSecret),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async upsertDefaultWorkflowDefinition(params: {
    workspaceId: string;
    slug: string;
    name: string;
    description: string;
    workflowType: string;
    scheduleCron: string;
    timezone: string;
    maxRetries: number;
    templateFile: string;
    createdByUserId: string | null;
  }): Promise<{ created: boolean; definition: SafeWorkflowDefinition }> {
    const existing = await this.findWorkflowDefinitionBySlug(
      params.workspaceId,
      params.slug,
    );
    if (existing) {
      return { created: false, definition: toSafeDefinition(existing) };
    }

    const [inserted] = await this.db
      .insert(workflowDefinitions)
      .values({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        slug: params.slug,
        name: params.name,
        description: params.description,
        workflowType: params.workflowType,
        scheduleCron: params.scheduleCron,
        timezone: params.timezone,
        maxRetries: params.maxRetries,
        templateFile: params.templateFile,
        isEnabled: true,
        createdByUserId: params.createdByUserId,
      })
      .onConflictDoNothing()
      .returning();

    if (!inserted) {
      const refetch = await this.findWorkflowDefinitionBySlug(
        params.workspaceId,
        params.slug,
      );
      return { created: false, definition: toSafeDefinition(refetch!) };
    }

    return { created: true, definition: toSafeDefinition(inserted) };
  }

  async updateWorkflowDefinition(
    workspaceId: string,
    id: string,
    patch: {
      isEnabled?: boolean;
      scheduleCron?: string;
      timezone?: string;
      n8nWorkflowId?: string | null;
      n8nWebhookUrl?: string | null;
      maxRetries?: number;
      encryptedWebhookSecret?: string;
      webhookSecretHint?: string;
    },
  ): Promise<SafeWorkflowDefinition | null> {
    const [updated] = await this.db
      .update(workflowDefinitions)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(
          eq(workflowDefinitions.workspaceId, workspaceId),
          eq(workflowDefinitions.id, id),
        ),
      )
      .returning();
    return updated ? toSafeDefinition(updated) : null;
  }

  // --- Workflow Runs ---
  async listWorkflowRuns(workspaceId: string, limit = 50) {
    return this.db
      .select()
      .from(workflowRuns)
      .where(eq(workflowRuns.workspaceId, workspaceId))
      .orderBy(desc(workflowRuns.startedAt))
      .limit(limit);
  }

  async findWorkflowRunById(workspaceId: string, runId: string) {
    const [row] = await this.db
      .select()
      .from(workflowRuns)
      .where(
        and(
          eq(workflowRuns.workspaceId, workspaceId),
          eq(workflowRuns.id, runId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findWorkflowRunByIdempotencyKey(
    workspaceId: string,
    idempotencyKey: string,
  ) {
    const [row] = await this.db
      .select()
      .from(workflowRuns)
      .where(
        and(
          eq(workflowRuns.workspaceId, workspaceId),
          eq(workflowRuns.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async createWorkflowRun(params: {
    workspaceId: string;
    workflowDefinitionId: string | null;
    workflowSlug: string;
    triggerSource: string;
    externalExecutionId: string | null;
    idempotencyKey: string | null;
    status: string;
    currentStep: string;
    stepLogs: WorkflowStepLog[];
    summary: Record<string, unknown>;
    errorMessage?: string | null;
    correlationId: string;
  }) {
    const now = new Date();
    const isTerminal = TERMINAL_RUN_STATUSES.has(params.status);
    try {
      const [created] = await this.db
        .insert(workflowRuns)
        .values({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          workflowDefinitionId: params.workflowDefinitionId,
          workflowSlug: params.workflowSlug,
          triggerSource: params.triggerSource,
          externalExecutionId: params.externalExecutionId,
          idempotencyKey: params.idempotencyKey,
          status: params.status,
          currentStep: params.currentStep,
          stepLogs: params.stepLogs,
          summary: params.summary,
          errorMessage: params.errorMessage ?? null,
          correlationId: params.correlationId,
          startedAt: now,
          completedAt: isTerminal ? now : null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return { run: created!, deduplicated: false };
    } catch (error) {
      if (params.idempotencyKey && extractPgCode(error) === "23505") {
        const existing = await this.findWorkflowRunByIdempotencyKey(
          params.workspaceId,
          params.idempotencyKey,
        );
        if (existing) {
          if (existing.workflowSlug !== params.workflowSlug) {
            throw new ConflictError(
              "Idempotency-Key đã được dùng cho một workflowSlug khác.",
            );
          }
          return { run: existing, deduplicated: true };
        }
      }
      throw error;
    }
  }

  async updateWorkflowRun(params: {
    workspaceId: string;
    runId: string;
    status?: string;
    currentStep?: string;
    appendStepLog?: WorkflowStepLog;
    summary?: Record<string, unknown>;
    errorMessage?: string | null;
  }) {
    return this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(workflowRuns)
        .where(
          and(
            eq(workflowRuns.workspaceId, params.workspaceId),
            eq(workflowRuns.id, params.runId),
          ),
        )
        .for("update")
        .limit(1);

      if (!locked) return null;

      // Never regress a terminal run back to queued/running from out-of-order events
      const requestedStatus = params.status ?? locked.status;
      const nextStatus =
        TERMINAL_RUN_STATUSES.has(locked.status) &&
        !TERMINAL_RUN_STATUSES.has(requestedStatus)
          ? locked.status
          : requestedStatus;

      const nextLogs = params.appendStepLog
        ? [...locked.stepLogs, params.appendStepLog].slice(-100)
        : locked.stepLogs;
      const nextSummary = params.summary
        ? { ...locked.summary, ...params.summary }
        : locked.summary;
      const isTerminal = TERMINAL_RUN_STATUSES.has(nextStatus);
      const now = new Date();

      const [updated] = await tx
        .update(workflowRuns)
        .set({
          status: nextStatus,
          currentStep: params.currentStep ?? locked.currentStep,
          stepLogs: nextLogs,
          summary: nextSummary,
          errorMessage:
            params.errorMessage !== undefined
              ? params.errorMessage
              : locked.errorMessage,
          completedAt: isTerminal ? (locked.completedAt ?? now) : null,
          updatedAt: now,
        })
        .where(
          and(
            eq(workflowRuns.workspaceId, params.workspaceId),
            eq(workflowRuns.id, params.runId),
          ),
        )
        .returning();

      return updated ?? null;
    });
  }

  /**
   * Executes inbound n8n webhook replay deduplication AND workflow_run mutation inside a
   * SINGLE database transaction:
   * - Duplicate deliveryId fails atomically with 409 ConflictError.
   * - Any transient failure rolls back the delivery row so n8n retries within 300s succeed cleanly.
   * - Updating an existing run enforces `run.workflowSlug === params.workflowSlug`.
   */
  async processInboundWebhookAtomically(params: {
    workspaceId: string;
    workflowDefinitionId: string;
    workflowSlug: string;
    deliveryId: string;
    eventType:
      | "workflow.started"
      | "workflow.step_completed"
      | "workflow.completed"
      | "workflow.failed"
      | "workflow.ping";
    payloadHash: string;
    workflowRunId?: string;
    externalExecutionId?: string;
    step: string;
    stepLog: WorkflowStepLog;
    summary?: Record<string, unknown>;
    errorMessage?: string;
    correlationId: string;
  }) {
    return this.db.transaction(async (tx) => {
      const now = new Date();

      let delivery: typeof webhookDeliveries.$inferSelect;
      try {
        const [inserted] = await tx
          .insert(webhookDeliveries)
          .values({
            id: crypto.randomUUID(),
            workspaceId: params.workspaceId,
            deliveryId: params.deliveryId,
            eventType: params.eventType,
            source: "n8n",
            signatureVerified: true,
            payloadHash: params.payloadHash,
            status: "processed",
            receivedAt: now,
            processedAt: now,
          })
          .returning();
        delivery = inserted!;
      } catch (error) {
        if (extractPgCode(error) === "23505") {
          throw new ConflictError(
            `Webhook delivery '${params.deliveryId}' đã được xử lý trước đó (chặn replay).`,
          );
        }
        throw error;
      }

      if (params.eventType === "workflow.ping") {
        return { delivery, run: null };
      }

      const targetStatus =
        params.eventType === "workflow.completed"
          ? "completed"
          : params.eventType === "workflow.failed"
            ? "failed"
            : "running";

      let run: typeof workflowRuns.$inferSelect;
      if (params.workflowRunId) {
        const [locked] = await tx
          .select()
          .from(workflowRuns)
          .where(
            and(
              eq(workflowRuns.workspaceId, params.workspaceId),
              eq(workflowRuns.id, params.workflowRunId),
            ),
          )
          .for("update")
          .limit(1);

        if (!locked) {
          throw new NotFoundError(
            "Không tìm thấy workflowRunId thuộc workspace này.",
          );
        }
        if (locked.workflowSlug !== params.workflowSlug) {
          throw new ConflictError(
            "workflowRunId không khớp với workflowSlug đã ký trong webhook.",
          );
        }

        const nextStatus =
          TERMINAL_RUN_STATUSES.has(locked.status) &&
          !TERMINAL_RUN_STATUSES.has(targetStatus)
            ? locked.status
            : targetStatus;
        const isTerminal = TERMINAL_RUN_STATUSES.has(nextStatus);

        const [updated] = await tx
          .update(workflowRuns)
          .set({
            status: nextStatus,
            currentStep: params.step,
            stepLogs: [...locked.stepLogs, params.stepLog].slice(-100),
            summary: params.summary
              ? { ...locked.summary, ...params.summary }
              : locked.summary,
            errorMessage:
              params.errorMessage !== undefined
                ? params.errorMessage
                : locked.errorMessage,
            completedAt: isTerminal ? (locked.completedAt ?? now) : null,
            updatedAt: now,
          })
          .where(
            and(
              eq(workflowRuns.workspaceId, params.workspaceId),
              eq(workflowRuns.id, locked.id),
            ),
          )
          .returning();
        run = updated!;
      } else {
        const isTerminal = TERMINAL_RUN_STATUSES.has(targetStatus);
        const [created] = await tx
          .insert(workflowRuns)
          .values({
            id: crypto.randomUUID(),
            workspaceId: params.workspaceId,
            workflowDefinitionId: params.workflowDefinitionId,
            workflowSlug: params.workflowSlug,
            triggerSource: "n8n_webhook",
            externalExecutionId: params.externalExecutionId ?? null,
            idempotencyKey: null,
            status: targetStatus,
            currentStep: params.step,
            stepLogs: [params.stepLog],
            summary: params.summary ?? {},
            errorMessage: params.errorMessage ?? null,
            correlationId: params.correlationId,
            startedAt: now,
            completedAt: isTerminal ? now : null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        run = created!;
      }

      const [linkedDelivery] = await tx
        .update(webhookDeliveries)
        .set({ workflowRunId: run.id, processedAt: now })
        .where(
          and(
            eq(webhookDeliveries.workspaceId, params.workspaceId),
            eq(webhookDeliveries.id, delivery.id),
          ),
        )
        .returning();

      return { delivery: linkedDelivery ?? delivery, run };
    });
  }

  async listWebhookDeliveries(workspaceId: string, limit = 30) {
    return this.db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.workspaceId, workspaceId))
      .orderBy(desc(webhookDeliveries.receivedAt))
      .limit(limit);
  }

  async getOverviewMetrics(workspaceId: string) {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [[enabledRow], [runs24hRow], [failed24hRow], [verifiedDeliveriesRow]] =
      await Promise.all([
        this.db
          .select({ value: count() })
          .from(workflowDefinitions)
          .where(
            and(
              eq(workflowDefinitions.workspaceId, workspaceId),
              eq(workflowDefinitions.isEnabled, true),
            ),
          ),
        this.db
          .select({ value: count() })
          .from(workflowRuns)
          .where(
            and(
              eq(workflowRuns.workspaceId, workspaceId),
              gte(workflowRuns.startedAt, since24h),
            ),
          ),
        this.db
          .select({ value: count() })
          .from(workflowRuns)
          .where(
            and(
              eq(workflowRuns.workspaceId, workspaceId),
              eq(workflowRuns.status, "failed"),
              gte(workflowRuns.startedAt, since24h),
            ),
          ),
        this.db
          .select({ value: count() })
          .from(webhookDeliveries)
          .where(
            and(
              eq(webhookDeliveries.workspaceId, workspaceId),
              eq(webhookDeliveries.signatureVerified, true),
              eq(webhookDeliveries.status, "processed"),
            ),
          ),
      ]);

    return {
      enabledWorkflows: Number(enabledRow?.value ?? 0),
      runsLast24h: Number(runs24hRow?.value ?? 0),
      failedRunsLast24h: Number(failed24hRow?.value ?? 0),
      verifiedDeliveriesCount: Number(verifiedDeliveriesRow?.value ?? 0),
    };
  }
}
