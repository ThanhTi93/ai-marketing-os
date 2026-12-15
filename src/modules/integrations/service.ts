import "server-only";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { decryptSecret, encryptSecret } from "@/core/security/encryption";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import { getPlatformAdapter } from "@/integrations/platforms/adapters";
import type {
  AdapterConfig,
  DecryptedIntegrationCredentials,
  IntegrationMode,
  IntegrationPlatform,
} from "@/integrations/platforms/types";
import { getEnv } from "@/lib/env";
import { redactSensitiveData, scrubSensitiveString } from "@/lib/logger";
import { getWorkspaceImagesDir } from "@/modules/marketing/visual-renderer";
import type { RequestActor, UserActor } from "@/types/auth";
import {
  IntegrationsRepository,
  isChannelCompatibleWithPlatform,
} from "./repository";
import type {
  CreateIntegrationInput,
  CreatePublishingJobInput,
  RetryPublishingJobInput,
  UpdateIntegrationInput,
} from "./schemas";

function actorIdOf(actor: RequestActor): string {
  return actor.type === "user" ? actor.userId : actor.serviceAccountId;
}

/**
 * Only exposes the last 4 characters when token length >= 16 so short tokens
 * can never be reconstructed from `credentialHint`.
 */
function buildCredentialHint(
  creds?: DecryptedIntegrationCredentials,
): string | null {
  if (!creds) return null;
  if (creds.accessToken) {
    const t = creds.accessToken.trim();
    return t.length >= 16 ? `••••${t.slice(-4)}` : "••••";
  }
  if (creds.username && creds.appPassword) {
    return `${creds.username} (App Password)`;
  }
  return null;
}

function validateAndNormalizeCredentials(
  platform: string,
  credentials: DecryptedIntegrationCredentials | undefined,
): { hasValidCreds: boolean; normalized?: DecryptedIntegrationCredentials } {
  if (!credentials) return { hasValidCreds: false };

  const accessToken = credentials.accessToken?.trim() || undefined;
  const refreshToken = credentials.refreshToken?.trim() || undefined;
  const clientId = credentials.clientId?.trim() || undefined;
  const clientSecret = credentials.clientSecret?.trim() || undefined;
  const username = credentials.username?.trim() || undefined;
  const appPassword = credentials.appPassword?.trim() || undefined;

  const providedAny = Boolean(
    accessToken || refreshToken || clientId || clientSecret || username || appPassword,
  );
  if (!providedAny) {
    throw new ValidationError(
      "Đối tượng credentials rỗng. Vui lòng nhập thông tin xác thực hợp lệ.",
    );
  }

  if ((username && !appPassword) || (!username && appPassword)) {
    throw new ValidationError(
      "WordPress Basic Auth yêu cầu nhập đầy đủ cả Username và App Password.",
    );
  }

  const isGooglePlatform = platform === "gsc" || platform === "ga4";

  if (platform !== "website_cms") {
    if (username || appPassword) {
      throw new ValidationError(
        `Nền tảng '${platform}' chỉ hỗ trợ OAuth Access Token, không sử dụng Username/App Password.`,
      );
    }
    if (!accessToken && !(isGooglePlatform && refreshToken)) {
      throw new ValidationError(
        `Nền tảng '${platform}' yêu cầu cung cấp OAuth Access Token${isGooglePlatform ? " hoặc Refresh Token" : ""}.`,
      );
    }
  } else if (!accessToken && !(username && appPassword)) {
    throw new ValidationError(
      "Website CMS yêu cầu cung cấp Bearer Token hoặc cặp Username + App Password.",
    );
  }

  return {
    hasValidCreds: true,
    normalized: {
      ...(accessToken ? { accessToken } : {}),
      ...(refreshToken ? { refreshToken } : {}),
      ...(clientId ? { clientId } : {}),
      ...(clientSecret ? { clientSecret } : {}),
      ...(username ? { username } : {}),
      ...(appPassword ? { appPassword } : {}),
    },
  };
}

function initialHealthForMode(
  mode: string,
  tokenExpiresAt: Date | null,
): { healthStatus: string; lastHealthError: string | null } {
  if (mode === "mock_sandbox") {
    return { healthStatus: "mock_sandbox", lastHealthError: null };
  }
  if (tokenExpiresAt && tokenExpiresAt.getTime() <= Date.now()) {
    return {
      healthStatus: "expired",
      lastHealthError: "Token đã hết hạn — vui lòng cập nhật OAuth Token mới.",
    };
  }
  return {
    healthStatus: "degraded",
    lastHealthError:
      "Chưa kiểm tra kết nối LIVE — hãy bấm 'Kiểm tra sức khỏe' để xác minh token.",
  };
}

export class IntegrationsService {
  constructor(
    private readonly repo: IntegrationsRepository = new IntegrationsRepository(),
    private readonly adapterFactory: typeof getPlatformAdapter = getPlatformAdapter,
    private readonly audit: typeof recordAuditLog = recordAuditLog,
  ) {}

  private decryptCredentials(
    encrypted: string | null,
  ): DecryptedIntegrationCredentials {
    if (!encrypted) return {};
    try {
      const env = getEnv();
      const json = decryptSecret(encrypted, env.ENCRYPTION_MASTER_KEY);
      return JSON.parse(json) as DecryptedIntegrationCredentials;
    } catch {
      throw new ValidationError(
        "Không thể giải mã thông tin xác thực đã lưu (khóa mã hóa có thể đã thay đổi). Vui lòng cập nhật lại OAuth Token.",
      );
    }
  }

  private toAdapterConfig(
    row: NonNullable<
      Awaited<ReturnType<IntegrationsRepository["findIntegrationWithSecret"]>>
    >,
  ): AdapterConfig {
    return {
      integrationId: row.id,
      platform: row.platform as IntegrationPlatform,
      mode: row.mode as IntegrationMode,
      accountIdentifier: row.accountIdentifier,
      endpointUrl: row.endpointUrl,
      credentials: this.decryptCredentials(row.encryptedCredentials),
      tokenExpiresAt: row.tokenExpiresAt,
    };
  }

  // --- Platform Integrations CRUD & Health ---
  async listIntegrations(workspaceId: string) {
    return this.repo.listIntegrations(workspaceId);
  }

  async getHealthSummary(workspaceId: string) {
    const integrations = await this.repo.listIntegrations(workspaceId);
    const counts = {
      total: integrations.length,
      healthy: integrations.filter((i) => i.healthStatus === "healthy").length,
      mockSandbox: integrations.filter((i) => i.healthStatus === "mock_sandbox")
        .length,
      degradedOrExpired: integrations.filter(
        (i) => i.healthStatus === "degraded" || i.healthStatus === "expired",
      ).length,
      disconnected: integrations.filter(
        (i) => i.healthStatus === "disconnected" || i.status === "disconnected",
      ).length,
    };
    return { counts, integrations };
  }

  async createIntegration(
    actor: UserActor,
    workspaceId: string,
    input: CreateIntegrationInput,
    correlationId: string,
  ) {
    let safeEndpoint: string | null = null;
    if (input.endpointUrl) {
      const parsed = assertSafeOutboundUrl(input.endpointUrl);
      if (parsed.protocol !== "https:") {
        throw new ValidationError("Endpoint URL bắt buộc sử dụng HTTPS.");
      }
      safeEndpoint = parsed.toString();
    }

    if (
      input.platform === "website_cms" &&
      input.mode === "live" &&
      !safeEndpoint
    ) {
      throw new ValidationError(
        "Chế độ LIVE cho Website CMS yêu cầu nhập Endpoint HTTPS hợp lệ.",
      );
    }

    const credCheck = validateAndNormalizeCredentials(
      input.platform,
      input.credentials,
    );

    if (input.mode === "live" && !credCheck.hasValidCreds) {
      throw new ValidationError(
        "Chế độ LIVE yêu cầu cung cấp OAuth Access Token hoặc thông tin xác thực API. Nếu chưa có, hãy chọn chế độ MOCK_SANDBOX để kiểm thử an toàn.",
      );
    }

    let encryptedCredentials: string | null = null;
    let credentialHint: string | null = null;
    if (credCheck.hasValidCreds && credCheck.normalized) {
      const env = getEnv();
      encryptedCredentials = encryptSecret(
        JSON.stringify(credCheck.normalized),
        env.ENCRYPTION_MASTER_KEY,
      );
      credentialHint = buildCredentialHint(credCheck.normalized);
    }

    const tokenExpiresAt = input.tokenExpiresAt
      ? new Date(input.tokenExpiresAt)
      : null;
    const initHealth = initialHealthForMode(input.mode, tokenExpiresAt);

    let safePublicUrl: string | null = null;
    if (input.publicUrl && input.publicUrl.trim()) {
      safePublicUrl = assertSafeOutboundUrl(input.publicUrl.trim()).toString();
    }

    const created = await this.repo.createIntegration({
      workspaceId,
      platform: input.platform,
      displayName: input.displayName,
      accountIdentifier: input.accountIdentifier,
      endpointUrl: safeEndpoint,
      metadata: safePublicUrl ? { publicUrl: safePublicUrl } : {},
      mode: input.mode,
      encryptedCredentials,
      credentialHint,
      scopes: [...input.scopes],
      healthStatus: initHealth.healthStatus,
      lastHealthError: initHealth.lastHealthError,
      tokenExpiresAt,
      createdByUserId: actor.userId,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "integration.created",
      resourceType: "platform_integration",
      resourceId: created.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        platform: created.platform,
        mode: created.mode,
        accountIdentifier: created.accountIdentifier,
      },
    });

    return created;
  }

  async updateIntegration(
    actor: UserActor,
    workspaceId: string,
    integrationId: string,
    input: UpdateIntegrationInput,
    correlationId: string,
  ) {
    const existing = await this.repo.findIntegrationWithSecret(
      workspaceId,
      integrationId,
    );
    if (!existing) {
      throw new NotFoundError("Không tìm thấy kết nối nền tảng trong workspace.");
    }

    const credCheck = validateAndNormalizeCredentials(
      existing.platform,
      input.credentials,
    );
    const hasNewCreds = credCheck.hasValidCreds;

    const patch: Parameters<IntegrationsRepository["updateIntegration"]>[2] = {};
    if (input.displayName !== undefined) patch.displayName = input.displayName;
    if (input.status !== undefined) patch.status = input.status;
    if (input.scopes !== undefined) patch.scopes = [...input.scopes];
    if (input.tokenExpiresAt !== undefined) {
      patch.tokenExpiresAt = input.tokenExpiresAt
        ? new Date(input.tokenExpiresAt)
        : null;
    }
    if (
      input.autoReplyEnabled !== undefined ||
      input.autoReplyAgentSlug !== undefined ||
      input.webhookVerifyToken !== undefined
    ) {
      const prevMeta = (existing.metadata ?? {}) as Record<string, unknown>;
      patch.metadata = {
        ...prevMeta,
        ...(input.autoReplyEnabled !== undefined
          ? { autoReplyEnabled: input.autoReplyEnabled }
          : {}),
        ...(input.autoReplyAgentSlug !== undefined
          ? { autoReplyAgentSlug: input.autoReplyAgentSlug }
          : {}),
        ...(input.webhookVerifyToken !== undefined
          ? { webhookVerifyToken: input.webhookVerifyToken }
          : {}),
      };
    }

    if (input.endpointUrl !== undefined) {
      let nextEndpoint: string | null = null;
      if (input.endpointUrl !== null) {
        const parsed = assertSafeOutboundUrl(input.endpointUrl);
        if (parsed.protocol !== "https:") {
          throw new ValidationError("Endpoint URL bắt buộc sử dụng HTTPS.");
        }
        nextEndpoint = parsed.toString();
      }
      // Anti-exfiltration rule: never forward an existing stored secret to a newly changed endpoint URL
      if (
        nextEndpoint !== existing.endpointUrl &&
        existing.encryptedCredentials &&
        !hasNewCreds
      ) {
        throw new ValidationError(
          "Thay đổi Endpoint URL yêu cầu nhập lại thông tin xác thực mới để chống rò rỉ credential đã lưu.",
        );
      }
      patch.endpointUrl = nextEndpoint;
    }

    if (hasNewCreds && credCheck.normalized) {
      const env = getEnv();
      patch.encryptedCredentials = encryptSecret(
        JSON.stringify(credCheck.normalized),
        env.ENCRYPTION_MASTER_KEY,
      );
      patch.credentialHint = buildCredentialHint(credCheck.normalized);
    }

    const nextMode = input.mode ?? existing.mode;
    const nextTokenExpiry =
      input.tokenExpiresAt !== undefined
        ? patch.tokenExpiresAt ?? null
        : existing.tokenExpiresAt;

    if (input.mode !== undefined || hasNewCreds) {
      if (
        nextMode === "live" &&
        !existing.encryptedCredentials &&
        !hasNewCreds
      ) {
        throw new ValidationError(
          "Không thể chuyển sang chế độ LIVE khi chưa cung cấp OAuth Token/Credential.",
        );
      }
      if (input.mode !== undefined) {
        patch.mode = input.mode;
      }
      const nextHealth = initialHealthForMode(nextMode, nextTokenExpiry);
      patch.healthStatus = nextHealth.healthStatus;
      patch.lastHealthError = nextHealth.lastHealthError;
    }

    // Properly evaluate clearing endpointUrl to null (avoid nullish coalescing fallback bug)
    const nextEndpointUrl =
      input.endpointUrl !== undefined
        ? (patch.endpointUrl ?? null)
        : existing.endpointUrl;
    if (
      existing.platform === "website_cms" &&
      nextMode === "live" &&
      !nextEndpointUrl
    ) {
      throw new ValidationError(
        "Website CMS chế độ LIVE yêu cầu có Endpoint HTTPS.",
      );
    }

    const updated = await this.repo.updateIntegration(
      workspaceId,
      integrationId,
      patch,
    );
    if (!updated) {
      throw new NotFoundError("Không tìm thấy kết nối nền tảng.");
    }

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "integration.updated",
      resourceType: "platform_integration",
      resourceId: integrationId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { updatedFields: Object.keys(input), mode: updated.mode },
    });

    return updated;
  }

  async deleteIntegration(
    actor: UserActor,
    workspaceId: string,
    integrationId: string,
    correlationId: string,
  ) {
    const ok = await this.repo.deleteIntegration(workspaceId, integrationId);
    if (!ok) {
      throw new NotFoundError("Không tìm thấy kết nối nền tảng.");
    }
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "integration.deleted",
      resourceType: "platform_integration",
      resourceId: integrationId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
  }

  async checkIntegrationHealth(params: {
    actor: RequestActor;
    workspaceId: string;
    integrationId: string;
    correlationId: string;
  }) {
    const row = await this.repo.findIntegrationWithSecret(
      params.workspaceId,
      params.integrationId,
    );
    if (!row) {
      throw new NotFoundError("Không tìm thấy kết nối nền tảng.");
    }

    const adapter = this.adapterFactory(row.platform as IntegrationPlatform);
    let result: Awaited<ReturnType<typeof adapter.checkHealth>>;
    try {
      const config = this.toAdapterConfig(row);
      result = await adapter.checkHealth(config);
    } catch (err) {
      result = {
        healthStatus: "disconnected",
        message: scrubSensitiveString(
          err instanceof Error
            ? err.message
            : "Không thể giải mã hoặc kiểm tra thông tin xác thực của kết nối.",
        ),
        checkedAt: new Date(),
      };
    }

    const updated = await this.repo.updateIntegration(
      params.workspaceId,
      params.integrationId,
      {
        healthStatus: result.healthStatus,
        lastHealthCheckAt: result.checkedAt,
        lastHealthError:
          result.healthStatus === "healthy" ||
          result.healthStatus === "mock_sandbox"
            ? null
            : scrubSensitiveString(result.message),
      },
    );

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "integration.health_checked",
      resourceType: "platform_integration",
      resourceId: params.integrationId,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: { healthStatus: result.healthStatus },
    });

    return { integration: updated!, health: result };
  }

  // --- Idempotent Publishing Queue ---
  async listPublishingJobs(workspaceId: string) {
    return this.repo.listPublishingJobs(workspaceId);
  }

  async publishContent(params: {
    actor: RequestActor;
    workspaceId: string;
    input: CreatePublishingJobInput;
    headerIdempotencyKey: string | null;
    correlationId: string;
  }) {
    if (
      params.headerIdempotencyKey &&
      params.input.idempotencyKey &&
      params.headerIdempotencyKey !== params.input.idempotencyKey
    ) {
      throw new ValidationError(
        "Header 'Idempotency-Key' và trường 'idempotencyKey' trong body không khớp.",
      );
    }

    const integrationRow = await this.repo.findIntegrationWithSecret(
      params.workspaceId,
      params.input.integrationId,
    );
    if (!integrationRow) {
      throw new NotFoundError(
        "Không tìm thấy tài khoản kênh kết nối trong workspace này.",
      );
    }
    if (integrationRow.status !== "active") {
      throw new ConflictError(
        `Kết nối '${integrationRow.displayName}' đang ở trạng thái '${integrationRow.status}', không thể xuất bản.`,
      );
    }
    if (
      integrationRow.platform !== "facebook" &&
      integrationRow.platform !== "tiktok" &&
      integrationRow.platform !== "website_cms"
    ) {
      throw new ValidationError(
        `Nền tảng '${integrationRow.platform}' chỉ dùng cho phân tích/đo lường, không hỗ trợ xuất bản bài viết.`,
      );
    }

    // Explicit human confirmation gate before live external social/CMS publishing
    if (
      integrationRow.mode === "live" &&
      params.actor.type === "user" &&
      !params.input.confirmLivePublish
    ) {
      throw new ValidationError(
        "Xuất bản thật (LIVE) lên nền tảng ngoài yêu cầu xác nhận rõ ràng (confirmLivePublish = true).",
      );
    }

    let safeMediaUrl: string | null = null;
    if (params.input.mediaUrl) {
      if (
        integrationRow.platform === "website_cms" &&
        /^data:image\/(?:webp|png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(
          params.input.mediaUrl,
        )
      ) {
        safeMediaUrl = params.input.mediaUrl;
      } else {
        const safeMedia = assertSafeOutboundUrl(params.input.mediaUrl);
        if (safeMedia.protocol !== "https:") {
          throw new ValidationError("Media URL phải sử dụng HTTPS.");
        }
        safeMediaUrl = safeMedia.toString();
      }
    }

    const idempotencyKey =
      params.headerIdempotencyKey ??
      params.input.idempotencyKey ??
      `pub-${params.input.contentItemId}-${params.input.integrationId}-${crypto.randomBytes(6).toString("hex")}`;

    const reserved = await this.repo.reserveNewPublishingJob({
      workspaceId: params.workspaceId,
      contentItemId: params.input.contentItemId,
      integrationId: integrationRow.id,
      platform: integrationRow.platform,
      executionMode: integrationRow.mode,
      calendarEntryId: params.input.calendarEntryId ?? null,
      idempotencyKey,
      mediaUrl: safeMediaUrl,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
    });

    if (reserved.deduplicated) {
      return { job: reserved.job, deduplicated: true };
    }

    let effectiveMediaUrl = safeMediaUrl;
    if (
      !effectiveMediaUrl &&
      integrationRow.platform === "website_cms" &&
      process.env.NODE_ENV !== "test"
    ) {
      const vbUrl = (
        reserved.version.seoMeta as
          | { visualBrief?: { imageUrl?: string } }
          | undefined
      )?.visualBrief?.imageUrl;
      const match =
        typeof vbUrl === "string"
          ? /\/content-images\/(img_[0-9]+_[a-f0-9]+)$/.exec(vbUrl)
          : null;
      if (match?.[1]) {
        try {
          const imgPath = path.join(
            getWorkspaceImagesDir(params.workspaceId),
            `${match[1]}.webp`,
          );
          const buf = await fs.readFile(imgPath);
          if (buf.byteLength > 0 && buf.byteLength <= 340 * 1024) {
            effectiveMediaUrl = `data:image/webp;base64,${buf.toString("base64")}`;
          }
        } catch {
          // Non-fatal: continue without auto-attached thumbnail
        }
      }
    }

    const adapter = this.adapterFactory(
      integrationRow.platform as IntegrationPlatform,
    );
    const startMs = Date.now();
    let execResult: Awaited<ReturnType<NonNullable<typeof adapter.publish>>>;
    try {
      execResult = adapter.publish
        ? await adapter.publish(this.toAdapterConfig(integrationRow), {
            contentItemId: reserved.job.contentItemId,
            approvedVersion: reserved.job.approvedVersion,
            title: reserved.version.title,
            hook: reserved.version.hook,
            body: reserved.version.body,
            cta: reserved.version.cta,
            hashtags: reserved.version.hashtags,
            seoMeta: reserved.version.seoMeta,
            mediaUrl: effectiveMediaUrl,
            extraCmsFields: params.input.extraCmsFields,
          })
        : {
            ok: false,
            executionMode: integrationRow.mode as IntegrationMode,
            errorMessage: "Adapter không hỗ trợ xuất bản.",
            summary: {},
          };
    } catch (err) {
      execResult = {
        ok: false,
        executionMode: integrationRow.mode as IntegrationMode,
        errorMessage: scrubSensitiveString(
          err instanceof Error
            ? err.message
            : "Lỗi ngoài ý muốn khi gọi adapter xuất bản.",
        ),
        summary: {},
      };
    }

    const durationMs = Date.now() - startMs;
    const finalized = await this.repo.finalizePublishingAttempt({
      workspaceId: params.workspaceId,
      jobId: reserved.job.id,
      contentItemId: reserved.job.contentItemId,
      calendarEntryId: reserved.job.calendarEntryId,
      executionMode: integrationRow.mode,
      attemptNumber: 1,
      ok: execResult.ok,
      httpStatus: execResult.httpStatus,
      externalPostId: execResult.externalPostId,
      externalPostUrl: execResult.externalPostUrl,
      errorMessage: execResult.errorMessage
        ? scrubSensitiveString(execResult.errorMessage)
        : undefined,
      summary: redactSensitiveData(execResult.summary) as Record<
        string,
        unknown
      >,
      durationMs,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action:
        finalized.status === "published"
          ? "publishing.succeeded"
          : "publishing.failed",
      resourceType: "publishing_job",
      resourceId: finalized.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: {
        platform: finalized.platform,
        executionMode: finalized.executionMode,
        contentItemId: finalized.contentItemId,
        approvedVersion: finalized.approvedVersion,
        externalPostId: finalized.externalPostId,
      },
    });

    return { job: finalized, deduplicated: false };
  }

  async retryPublishingJob(params: {
    actor: RequestActor;
    workspaceId: string;
    jobId: string;
    input?: RetryPublishingJobInput;
    correlationId: string;
  }) {
    const input = params.input ?? {
      confirmLivePublish: false,
      action: "retry" as const,
    };

    // Stale-lease operator recovery: safely release stuck 'publishing' jobs (> 2m) back to 'failed'
    if (input.action === "recover_stale") {
      const recovered = await this.repo.recoverStalePublishingJob(
        params.workspaceId,
        params.jobId,
      );
      await this.audit({
        workspaceId: params.workspaceId,
        actorType: params.actor.type,
        actorId: actorIdOf(params.actor),
        action: "publishing.stale_recovered",
        resourceType: "publishing_job",
        resourceId: recovered.id,
        correlationId: params.correlationId,
        ipAddress: params.actor.ipAddress,
      });
      return { job: recovered };
    }

    // Pre-check job & integration BEFORE burning an attempt count
    const existingJob = await this.repo.findPublishingJobById(
      params.workspaceId,
      params.jobId,
    );
    if (!existingJob) {
      throw new NotFoundError("Không tìm thấy lệnh xuất bản.");
    }
    if (!existingJob.integrationId) {
      throw new ConflictError("Kênh kết nối của lệnh xuất bản đã bị xóa.");
    }

    const integrationRow = await this.repo.findIntegrationWithSecret(
      params.workspaceId,
      existingJob.integrationId,
    );
    if (!integrationRow || integrationRow.status !== "active") {
      throw new ConflictError(
        "Kết nối nền tảng không còn hoạt động để thử lại.",
      );
    }

    // Prevent mock_sandbox -> live escalation or platform drift on retry
    if (integrationRow.mode !== existingJob.executionMode) {
      throw new ConflictError(
        `Chế độ vận hành của kênh đã thay đổi (${existingJob.executionMode} -> ${integrationRow.mode}). Hãy tạo lệnh xuất bản mới thay vì retry lệnh cũ.`,
      );
    }
    if (integrationRow.platform !== existingJob.platform) {
      throw new ConflictError(
        "Nền tảng của kết nối không còn khớp với lệnh xuất bản ban đầu.",
      );
    }

    // Enforce explicit human confirmation gate on LIVE retries too
    if (
      integrationRow.mode === "live" &&
      params.actor.type === "user" &&
      !input.confirmLivePublish
    ) {
      throw new ValidationError(
        "Thử lại xuất bản THẬT (LIVE) yêu cầu xác nhận rõ ràng (confirmLivePublish = true).",
      );
    }

    let safeOverrideMediaUrl: string | null | undefined = undefined;
    if (input.mediaUrl !== undefined) {
      if (input.mediaUrl === null) {
        safeOverrideMediaUrl = null;
      } else {
        const parsed = assertSafeOutboundUrl(input.mediaUrl);
        if (parsed.protocol !== "https:") {
          throw new ValidationError("Media URL phải sử dụng HTTPS.");
        }
        safeOverrideMediaUrl = parsed.toString();
      }
    }

    const reserved = await this.repo.reserveRetryAttempt({
      workspaceId: params.workspaceId,
      jobId: params.jobId,
      overrideMediaUrl: safeOverrideMediaUrl,
    });

    if (
      !isChannelCompatibleWithPlatform(
        reserved.itemChannel,
        integrationRow.platform,
      )
    ) {
      const failed = await this.repo.finalizePublishingAttempt({
        workspaceId: params.workspaceId,
        jobId: reserved.job.id,
        contentItemId: reserved.job.contentItemId,
        calendarEntryId: reserved.job.calendarEntryId,
        executionMode: integrationRow.mode,
        attemptNumber: reserved.job.attemptCount,
        ok: false,
        errorMessage: `Kênh nội dung '${reserved.itemChannel}' không tương thích với tích hợp '${integrationRow.platform}'.`,
        summary: {},
        durationMs: 0,
      });
      return { job: failed };
    }

    const adapter = this.adapterFactory(
      integrationRow.platform as IntegrationPlatform,
    );
    const startMs = Date.now();
    let execResult: Awaited<ReturnType<NonNullable<typeof adapter.publish>>>;
    try {
      execResult = adapter.publish
        ? await adapter.publish(this.toAdapterConfig(integrationRow), {
            contentItemId: reserved.job.contentItemId,
            approvedVersion: reserved.job.approvedVersion,
            title: reserved.version.title,
            hook: reserved.version.hook,
            body: reserved.version.body,
            cta: reserved.version.cta,
            hashtags: reserved.version.hashtags,
            seoMeta: reserved.version.seoMeta,
            mediaUrl: reserved.job.mediaUrl ?? null,
          })
        : {
            ok: false,
            executionMode: integrationRow.mode as IntegrationMode,
            errorMessage: "Adapter không hỗ trợ xuất bản.",
            summary: {},
          };
    } catch (err) {
      execResult = {
        ok: false,
        executionMode: integrationRow.mode as IntegrationMode,
        errorMessage: scrubSensitiveString(
          err instanceof Error
            ? err.message
            : "Lỗi ngoài ý muốn khi thử lại xuất bản.",
        ),
        summary: {},
      };
    }

    const finalized = await this.repo.finalizePublishingAttempt({
      workspaceId: params.workspaceId,
      jobId: reserved.job.id,
      contentItemId: reserved.job.contentItemId,
      calendarEntryId: reserved.job.calendarEntryId,
      executionMode: integrationRow.mode,
      attemptNumber: reserved.job.attemptCount,
      ok: execResult.ok,
      httpStatus: execResult.httpStatus,
      externalPostId: execResult.externalPostId,
      externalPostUrl: execResult.externalPostUrl,
      errorMessage: execResult.errorMessage
        ? scrubSensitiveString(execResult.errorMessage)
        : undefined,
      summary: redactSensitiveData(execResult.summary) as Record<
        string,
        unknown
      >,
      durationMs: Date.now() - startMs,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action:
        finalized.status === "published"
          ? "publishing.retry_succeeded"
          : "publishing.retry_failed",
      resourceType: "publishing_job",
      resourceId: finalized.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: {
        attemptCount: finalized.attemptCount,
        externalPostId: finalized.externalPostId,
      },
    });

    return { job: finalized };
  }

  async getOverviewMetrics(workspaceId: string) {
    return this.repo.getOverviewMetrics(workspaceId);
  }
}
