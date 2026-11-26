import "server-only";
import { DEFAULT_WORKFLOW_TEMPLATES } from "@/config/default-workflows";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { decryptSecret, encryptSecret } from "@/core/security/encryption";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import {
  generateWebhookSecret,
  verifyWebhookSignature,
  WEBHOOK_DELIVERY_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from "@/core/security/webhook-hmac";
import type { WorkflowStepLog } from "@/database/schema";
import { getEnv } from "@/lib/env";
import { redactSensitiveData, scrubSensitiveString } from "@/lib/logger";
import type { RequestActor, UserActor } from "@/types/auth";
import { AutomationRepository } from "./repository";
import {
  inboundN8nWebhookSchema,
  type CreateWorkflowRunInput,
  type UpdateWorkflowDefinitionInput,
  type UpdateWorkflowRunInput,
} from "./schemas";

function actorIdOf(actor: RequestActor): string {
  return actor.type === "user" ? actor.userId : actor.serviceAccountId;
}

function sanitizeJsonRecord(
  obj: Record<string, unknown>,
): Record<string, unknown> {
  return redactSensitiveData(obj) as Record<string, unknown>;
}

const UNIFORM_WEBHOOK_AUTH_ERROR =
  "Xác thực HMAC-SHA256 webhook thất bại hoặc workflow chưa bật/chưa cấu hình secret.";

export class AutomationService {
  constructor(
    private readonly repo: AutomationRepository = new AutomationRepository(),
    private readonly audit: typeof recordAuditLog = recordAuditLog,
  ) {}

  async listWorkflowDefinitions(workspaceId: string) {
    return this.repo.listWorkflowDefinitions(workspaceId);
  }

  async seedDefaultWorkflows(
    actor: UserActor,
    workspaceId: string,
    workspaceTimezone: string,
    correlationId: string,
  ) {
    let createdCount = 0;
    const definitions = [];

    for (const tpl of DEFAULT_WORKFLOW_TEMPLATES) {
      const res = await this.repo.upsertDefaultWorkflowDefinition({
        workspaceId,
        slug: tpl.slug,
        name: tpl.name,
        description: tpl.description,
        workflowType: tpl.workflowType,
        scheduleCron: tpl.scheduleCron,
        timezone: workspaceTimezone || tpl.timezone,
        maxRetries: tpl.maxRetries,
        templateFile: tpl.templateFile,
        createdByUserId: actor.userId,
      });
      if (res.created) createdCount += 1;
      definitions.push(res.definition);
    }

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "workflows.defaults_seeded",
      resourceType: "workflow_definition",
      resourceId: workspaceId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { createdCount, total: definitions.length },
    });

    return { createdCount, definitions };
  }

  async updateWorkflowDefinition(
    actor: UserActor,
    workspaceId: string,
    workflowId: string,
    input: UpdateWorkflowDefinitionInput,
    correlationId: string,
  ) {
    const patch: Parameters<AutomationRepository["updateWorkflowDefinition"]>[2] =
      {};

    if (input.isEnabled !== undefined) patch.isEnabled = input.isEnabled;
    if (input.scheduleCron !== undefined) patch.scheduleCron = input.scheduleCron;
    if (input.timezone !== undefined) patch.timezone = input.timezone;
    if (input.n8nWorkflowId !== undefined)
      patch.n8nWorkflowId = input.n8nWorkflowId;
    if (input.maxRetries !== undefined) patch.maxRetries = input.maxRetries;

    if (input.n8nWebhookUrl !== undefined) {
      if (input.n8nWebhookUrl === null) {
        patch.n8nWebhookUrl = null;
      } else {
        const safeUrl = assertSafeOutboundUrl(input.n8nWebhookUrl);
        if (safeUrl.protocol !== "https:") {
          throw new ValidationError("URL webhook n8n bắt buộc sử dụng HTTPS.");
        }
        patch.n8nWebhookUrl = safeUrl.toString();
      }
    }

    let plainWebhookSecretOnce: string | null = null;
    if (input.rotateWebhookSecret) {
      const generated = generateWebhookSecret();
      const env = getEnv();
      patch.encryptedWebhookSecret = encryptSecret(
        generated.secret,
        env.ENCRYPTION_MASTER_KEY,
      );
      patch.webhookSecretHint = generated.hint;
      plainWebhookSecretOnce = generated.secret;
    }

    const updated = await this.repo.updateWorkflowDefinition(
      workspaceId,
      workflowId,
      patch,
    );
    if (!updated) {
      throw new NotFoundError(
        "Không tìm thấy cấu hình workflow trong workspace này.",
      );
    }

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: input.rotateWebhookSecret
        ? "workflow.webhook_secret_rotated"
        : "workflow.updated",
      resourceType: "workflow_definition",
      resourceId: workflowId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        updatedFields: Object.keys(input),
        webhookSecretHint: updated.webhookSecretHint,
      },
    });

    return {
      workflow: updated,
      ...(plainWebhookSecretOnce
        ? { webhookSecret: plainWebhookSecretOnce }
        : {}),
    };
  }

  // --- Workflow Runs ---
  async listWorkflowRuns(workspaceId: string) {
    return this.repo.listWorkflowRuns(workspaceId);
  }

  async getWorkflowRun(workspaceId: string, runId: string) {
    const run = await this.repo.findWorkflowRunById(workspaceId, runId);
    if (!run) {
      throw new NotFoundError("Không tìm thấy lượt thực thi workflow.");
    }
    return run;
  }

  async createWorkflowRun(params: {
    actor: RequestActor;
    workspaceId: string;
    input: CreateWorkflowRunInput;
    correlationId: string;
  }) {
    if (params.input.idempotencyKey) {
      const existing = await this.repo.findWorkflowRunByIdempotencyKey(
        params.workspaceId,
        params.input.idempotencyKey,
      );
      if (existing) {
        if (existing.workflowSlug !== params.input.workflowSlug) {
          throw new ConflictError(
            "Idempotency-Key đã được sử dụng cho một workflowSlug khác.",
          );
        }
        return { run: existing, deduplicated: true };
      }
    }

    let definitionId: string | null = null;
    if (params.input.workflowDefinitionId) {
      const def = await this.repo.findWorkflowDefinitionById(
        params.workspaceId,
        params.input.workflowDefinitionId,
      );
      if (!def) {
        throw new ValidationError(
          "Workflow definition không tồn tại trong workspace này.",
        );
      }
      definitionId = def.id;
    } else {
      const bySlug = await this.repo.findWorkflowDefinitionBySlug(
        params.workspaceId,
        params.input.workflowSlug,
      );
      definitionId = bySlug?.id ?? null;
    }

    const nowIso = new Date().toISOString();
    const sanitizedLogs: WorkflowStepLog[] = params.input.stepLogs.map((l) => ({
      step: l.step,
      status: l.status,
      message: scrubSensitiveString(l.message),
      startedAt: l.startedAt ?? nowIso,
      completedAt: l.completedAt,
      durationMs: l.durationMs,
      metadata: l.metadata ? sanitizeJsonRecord(l.metadata) : undefined,
    }));

    const created = await this.repo.createWorkflowRun({
      workspaceId: params.workspaceId,
      workflowDefinitionId: definitionId,
      workflowSlug: params.input.workflowSlug,
      triggerSource: params.input.triggerSource,
      externalExecutionId: params.input.externalExecutionId ?? null,
      idempotencyKey: params.input.idempotencyKey ?? null,
      status: "running",
      currentStep: params.input.currentStep,
      stepLogs: sanitizedLogs,
      summary: sanitizeJsonRecord(params.input.summary),
      correlationId: params.correlationId,
    });

    if (!created.deduplicated) {
      await this.audit({
        workspaceId: params.workspaceId,
        actorType: params.actor.type,
        actorId: actorIdOf(params.actor),
        action: "workflow_run.started",
        resourceType: "workflow_run",
        resourceId: created.run.id,
        correlationId: params.correlationId,
        ipAddress: params.actor.ipAddress,
        metadata: {
          workflowSlug: created.run.workflowSlug,
          triggerSource: created.run.triggerSource,
        },
      });
    }

    return created;
  }

  async updateWorkflowRun(params: {
    actor: RequestActor;
    workspaceId: string;
    runId: string;
    input: UpdateWorkflowRunInput;
    correlationId: string;
  }) {
    const nowIso = new Date().toISOString();
    const appendStepLog: WorkflowStepLog | undefined = params.input.appendStepLog
      ? {
          step: params.input.appendStepLog.step,
          status: params.input.appendStepLog.status,
          message: scrubSensitiveString(params.input.appendStepLog.message),
          startedAt: params.input.appendStepLog.startedAt ?? nowIso,
          completedAt: params.input.appendStepLog.completedAt ?? nowIso,
          durationMs: params.input.appendStepLog.durationMs,
          metadata: params.input.appendStepLog.metadata
            ? sanitizeJsonRecord(params.input.appendStepLog.metadata)
            : undefined,
        }
      : undefined;

    const updated = await this.repo.updateWorkflowRun({
      workspaceId: params.workspaceId,
      runId: params.runId,
      status: params.input.status,
      currentStep: params.input.currentStep,
      appendStepLog,
      summary: params.input.summary
        ? sanitizeJsonRecord(params.input.summary)
        : undefined,
      errorMessage:
        params.input.errorMessage !== undefined
          ? params.input.errorMessage === null
            ? null
            : scrubSensitiveString(params.input.errorMessage)
          : undefined,
    });

    if (!updated) {
      throw new NotFoundError("Không tìm thấy lượt thực thi workflow.");
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "workflow_run.updated",
      resourceType: "workflow_run",
      resourceId: updated.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: {
        status: updated.status,
        currentStep: updated.currentStep,
      },
    });

    return updated;
  }

  /**
   * Inbound n8n Webhook:
   * - Strictly tenant-scoped & workflow-scoped: verifies HMAC ONLY against the enabled
   *   `workflow_definitions` row matching `(workspaceId, payload.workflowSlug)` — NO global
   *   cross-tenant secret fallback and NO disabled-workflow acceptance.
   * - Returns uniform 401 on missing workspace, disabled workflow, missing secret, or invalid HMAC
   *   (prevents workspace/workflow existence enumeration).
   * - Atomically records `webhook_deliveries` + mutates `workflow_runs` in one transaction so
   *   replays are blocked with 409 while transient DB errors roll back cleanly for retries.
   */
  async handleInboundN8nWebhook(params: {
    workspaceId: string;
    rawBody: string;
    headers: Headers;
    ipAddress?: string;
    correlationId: string;
  }) {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(params.rawBody);
    } catch {
      throw new ValidationError("Payload webhook không phải JSON hợp lệ.");
    }

    const parsedSlug =
      typeof rawJson === "object" &&
      rawJson !== null &&
      "workflowSlug" in rawJson &&
      typeof (rawJson as { workflowSlug?: unknown }).workflowSlug === "string"
        ? (rawJson as { workflowSlug: string }).workflowSlug.trim()
        : "";

    if (!/^[a-z0-9-]{2,100}$/.test(parsedSlug)) {
      throw new UnauthorizedError(UNIFORM_WEBHOOK_AUTH_ERROR);
    }

    const env = getEnv();
    const defWithSecret = await this.repo.findEnabledWorkflowWebhookSecret(
      params.workspaceId,
      parsedSlug,
    );
    if (!defWithSecret?.encryptedWebhookSecret) {
      throw new UnauthorizedError(UNIFORM_WEBHOOK_AUTH_ERROR);
    }

    let decryptedSecret: string;
    try {
      decryptedSecret = decryptSecret(
        defWithSecret.encryptedWebhookSecret,
        env.ENCRYPTION_MASTER_KEY,
      );
    } catch {
      throw new UnauthorizedError(UNIFORM_WEBHOOK_AUTH_ERROR);
    }

    let verifiedMeta;
    try {
      verifiedMeta = verifyWebhookSignature({
        secret: decryptedSecret,
        timestampHeader: params.headers.get(WEBHOOK_TIMESTAMP_HEADER),
        deliveryIdHeader: params.headers.get(WEBHOOK_DELIVERY_HEADER),
        signatureHeader: params.headers.get(WEBHOOK_SIGNATURE_HEADER),
        rawBody: params.rawBody,
      });
    } catch {
      throw new UnauthorizedError(UNIFORM_WEBHOOK_AUTH_ERROR);
    }

    // Validate full payload strictly AFTER cryptographic HMAC authentication succeeds
    const payload = inboundN8nWebhookSchema.parse(rawJson);
    const nowIso = new Date().toISOString();
    const step = payload.step ?? payload.event;
    const sanitizedError = payload.errorMessage
      ? scrubSensitiveString(payload.errorMessage)
      : undefined;
    const stepLog: WorkflowStepLog = {
      step,
      status: payload.event === "workflow.failed" ? "failed" : "completed",
      message: scrubSensitiveString(
        payload.message ?? payload.errorMessage ?? payload.event,
      ),
      startedAt: nowIso,
      completedAt: nowIso,
      durationMs: payload.durationMs,
    };

    const result = await this.repo.processInboundWebhookAtomically({
      workspaceId: params.workspaceId,
      workflowDefinitionId: defWithSecret.id,
      workflowSlug: payload.workflowSlug,
      deliveryId: verifiedMeta.deliveryId,
      eventType: payload.event,
      payloadHash: verifiedMeta.payloadHash,
      workflowRunId: payload.workflowRunId,
      externalExecutionId: payload.externalExecutionId,
      step,
      stepLog,
      summary: payload.summary ? sanitizeJsonRecord(payload.summary) : undefined,
      errorMessage: sanitizedError,
      correlationId: params.correlationId,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: "system",
      actorId: "n8n_webhook",
      action: `webhook.n8n.${payload.event}`,
      resourceType: result.run ? "workflow_run" : "webhook_delivery",
      resourceId: result.run?.id ?? result.delivery.id,
      correlationId: params.correlationId,
      ipAddress: params.ipAddress,
      metadata: {
        deliveryId: verifiedMeta.deliveryId,
        workflowSlug: payload.workflowSlug,
      },
    });

    return result;
  }

  async listWebhookDeliveries(workspaceId: string) {
    return this.repo.listWebhookDeliveries(workspaceId);
  }

  async getOverviewMetrics(workspaceId: string) {
    return this.repo.getOverviewMetrics(workspaceId);
  }
}
