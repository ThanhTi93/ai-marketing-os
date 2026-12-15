import "server-only";
import crypto from "crypto";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { getDb, type Database } from "@/database";
import {
  contentCalendar,
  contentItems,
  contentVersions,
  platformIntegrations,
  publishingJobAttempts,
  publishingJobs,
} from "@/database/schema";

const STALE_PUBLISHING_LEASE_MS = 2 * 60 * 1000; // 2 minutes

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

export function isChannelCompatibleWithPlatform(
  contentChannel: string,
  integrationPlatform: string,
): boolean {
  if (integrationPlatform === "facebook") return contentChannel === "facebook";
  if (integrationPlatform === "tiktok") return contentChannel === "tiktok";
  if (integrationPlatform === "website_cms") {
    return contentChannel === "website" || contentChannel === "landing_page";
  }
  return false;
}

export interface SafePlatformIntegration {
  id: string;
  workspaceId: string;
  platform: string;
  displayName: string;
  accountIdentifier: string;
  endpointUrl: string | null;
  mode: string;
  hasCredentials: boolean;
  credentialHint: string | null;
  scopes: string[];
  status: string;
  healthStatus: string;
  lastHealthCheckAt: Date | null;
  lastHealthError: string | null;
  tokenExpiresAt: Date | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

function toSafeIntegration(
  row: typeof platformIntegrations.$inferSelect,
): SafePlatformIntegration {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    platform: row.platform,
    displayName: row.displayName,
    accountIdentifier: row.accountIdentifier,
    endpointUrl: row.endpointUrl,
    mode: row.mode,
    hasCredentials: Boolean(row.encryptedCredentials),
    credentialHint: row.credentialHint,
    scopes: row.scopes,
    status: row.status,
    healthStatus: row.healthStatus,
    lastHealthCheckAt: row.lastHealthCheckAt,
    lastHealthError: row.lastHealthError,
    tokenExpiresAt: row.tokenExpiresAt,
    metadata: row.metadata ?? {},
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class IntegrationsRepository {
  constructor(private readonly db: Database = getDb()) {}

  // --- Platform Integrations ---
  async listIntegrations(
    workspaceId: string,
  ): Promise<SafePlatformIntegration[]> {
    const rows = await this.db
      .select()
      .from(platformIntegrations)
      .where(eq(platformIntegrations.workspaceId, workspaceId))
      .orderBy(
        platformIntegrations.platform,
        desc(platformIntegrations.createdAt),
      );
    return rows.map(toSafeIntegration);
  }

  async findIntegrationWithSecret(workspaceId: string, integrationId: string) {
    const [row] = await this.db
      .select()
      .from(platformIntegrations)
      .where(
        and(
          eq(platformIntegrations.workspaceId, workspaceId),
          eq(platformIntegrations.id, integrationId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async createIntegration(params: {
    workspaceId: string;
    platform: string;
    displayName: string;
    accountIdentifier: string;
    endpointUrl: string | null;
    mode: string;
    encryptedCredentials: string | null;
    credentialHint: string | null;
    scopes: string[];
    healthStatus: string;
    lastHealthError?: string | null;
    tokenExpiresAt: Date | null;
    metadata?: Record<string, unknown>;
    createdByUserId: string | null;
  }): Promise<SafePlatformIntegration> {
    try {
      const [created] = await this.db
        .insert(platformIntegrations)
        .values({
          id: crypto.randomUUID(),
          ...params,
          lastHealthError: params.lastHealthError ?? null,
          status: "active",
        })
        .returning();
      return toSafeIntegration(created!);
    } catch (error) {
      if (extractPgCode(error) === "23505") {
        throw new ConflictError(
          `Tài khoản '${params.accountIdentifier}' trên nền tảng '${params.platform}' đã được kết nối trong workspace này.`,
        );
      }
      throw error;
    }
  }

  async updateIntegration(
    workspaceId: string,
    integrationId: string,
    patch: {
      displayName?: string;
      endpointUrl?: string | null;
      mode?: string;
      status?: string;
      encryptedCredentials?: string | null;
      credentialHint?: string | null;
      scopes?: string[];
      healthStatus?: string;
      lastHealthCheckAt?: Date | null;
      lastHealthError?: string | null;
      tokenExpiresAt?: Date | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<SafePlatformIntegration | null> {
    const [updated] = await this.db
      .update(platformIntegrations)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(
          eq(platformIntegrations.workspaceId, workspaceId),
          eq(platformIntegrations.id, integrationId),
        ),
      )
      .returning();
    return updated ? toSafeIntegration(updated) : null;
  }

  async deleteIntegration(
    workspaceId: string,
    integrationId: string,
  ): Promise<boolean> {
    const deleted = await this.db
      .delete(platformIntegrations)
      .where(
        and(
          eq(platformIntegrations.workspaceId, workspaceId),
          eq(platformIntegrations.id, integrationId),
        ),
      )
      .returning({ id: platformIntegrations.id });
    return deleted.length > 0;
  }

  // --- Publishing Jobs & Attempts ---
  async listPublishingJobs(workspaceId: string, limit = 60) {
    const rows = await this.db
      .select({
        id: publishingJobs.id,
        workspaceId: publishingJobs.workspaceId,
        contentItemId: publishingJobs.contentItemId,
        contentTitle: contentItems.title,
        approvedVersion: publishingJobs.approvedVersion,
        calendarEntryId: publishingJobs.calendarEntryId,
        integrationId: publishingJobs.integrationId,
        integrationName: platformIntegrations.displayName,
        platform: publishingJobs.platform,
        executionMode: publishingJobs.executionMode,
        idempotencyKey: publishingJobs.idempotencyKey,
        mediaUrl: publishingJobs.mediaUrl,
        status: publishingJobs.status,
        attemptCount: publishingJobs.attemptCount,
        maxAttempts: publishingJobs.maxAttempts,
        externalPostId: publishingJobs.externalPostId,
        externalPostUrl: publishingJobs.externalPostUrl,
        lastError: publishingJobs.lastError,
        responseSummary: publishingJobs.responseSummary,
        publishedAt: publishingJobs.publishedAt,
        createdAt: publishingJobs.createdAt,
        updatedAt: publishingJobs.updatedAt,
      })
      .from(publishingJobs)
      .innerJoin(
        contentItems,
        and(
          eq(publishingJobs.contentItemId, contentItems.id),
          eq(contentItems.workspaceId, workspaceId),
        ),
      )
      .leftJoin(
        platformIntegrations,
        and(
          eq(publishingJobs.integrationId, platformIntegrations.id),
          eq(platformIntegrations.workspaceId, workspaceId),
        ),
      )
      .where(eq(publishingJobs.workspaceId, workspaceId))
      .orderBy(desc(publishingJobs.createdAt))
      .limit(limit);

    if (rows.length === 0) {
      return [];
    }

    const jobIds = rows.map((r) => r.id);
    const attemptRows = await this.db
      .select()
      .from(publishingJobAttempts)
      .where(
        and(
          eq(publishingJobAttempts.workspaceId, workspaceId),
          inArray(publishingJobAttempts.jobId, jobIds),
        ),
      )
      .orderBy(desc(publishingJobAttempts.attemptNumber));

    const attemptsByJob = new Map<
      string,
      Array<typeof publishingJobAttempts.$inferSelect>
    >();
    for (const a of attemptRows) {
      const list = attemptsByJob.get(a.jobId) ?? [];
      list.push(a);
      attemptsByJob.set(a.jobId, list);
    }

    return rows.map((r) => ({
      ...r,
      attempts: attemptsByJob.get(r.id) ?? [],
    }));
  }

  async findPublishingJobById(workspaceId: string, jobId: string) {
    const [row] = await this.db
      .select()
      .from(publishingJobs)
      .where(
        and(
          eq(publishingJobs.workspaceId, workspaceId),
          eq(publishingJobs.id, jobId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  /**
   * Atomically locks the parent `content_items` row FIRST (consistent lock ordering),
   * checks idempotency key, verifies Approval Gate (`approved` | `scheduled` | `published`
   * with `approvedVersion === currentVersion`), validates channel-to-platform compatibility,
   * guards against duplicate publishing on the same integration, and creates the job row.
   */
  async reserveNewPublishingJob(params: {
    workspaceId: string;
    contentItemId: string;
    integrationId: string;
    platform: string;
    executionMode: string;
    calendarEntryId: string | null;
    idempotencyKey: string;
    mediaUrl: string | null;
    createdByUserId: string | null;
  }) {
    return this.db.transaction(async (tx) => {
      // 1. Lock parent content_items row FIRST (eliminates parent/child lock inversion)
      const [item] = await tx
        .select()
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        )
        .for("update")
        .limit(1);

      if (!item) {
        throw new NotFoundError("Không tìm thấy bài viết trong workspace này.");
      }

      // 2. Check idempotency key under content_items lock (prevents concurrent body-key race)
      const [existingByKey] = await tx
        .select()
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, params.workspaceId),
            eq(publishingJobs.idempotencyKey, params.idempotencyKey),
          ),
        )
        .limit(1);

      if (existingByKey) {
        if (
          existingByKey.contentItemId !== params.contentItemId ||
          existingByKey.integrationId !== params.integrationId
        ) {
          throw new ConflictError(
            "Idempotency-Key đã được dùng cho một bài viết hoặc kênh xuất bản khác.",
          );
        }
        return {
          deduplicated: true as const,
          job: existingByKey,
          itemChannel: item.channel,
          version: null,
        };
      }

      // 3. Enforce strict Approval Gate (allow 'published' so multi-integration publishing works)
      const allowedStatuses = new Set(["approved", "scheduled", "published"]);
      if (
        !allowedStatuses.has(item.status) ||
        item.approvedVersion === null ||
        item.approvedVersion !== item.currentVersion
      ) {
        throw new ConflictError(
          `Bài viết ở trạng thái '${item.status}' chưa được con người phê duyệt cho phiên bản mới nhất (v${item.currentVersion}). Chỉ được phép xuất bản phiên bản APPROVED.`,
        );
      }

      // 4. Enforce channel-to-platform compatibility BEFORE inserting any job row
      if (!isChannelCompatibleWithPlatform(item.channel, params.platform)) {
        throw new ValidationError(
          `Kênh nội dung '${item.channel}' không tương thích với tích hợp '${params.platform}'.`,
        );
      }

      // 5. Guard against duplicate publishing of same (contentItemId, approvedVersion, integrationId)
      const [duplicateJob] = await tx
        .select()
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, params.workspaceId),
            eq(publishingJobs.contentItemId, item.id),
            eq(publishingJobs.approvedVersion, item.approvedVersion),
            eq(publishingJobs.integrationId, params.integrationId),
            inArray(publishingJobs.status, ["publishing", "published"]),
          ),
        )
        .limit(1);

      if (duplicateJob) {
        throw new ConflictError(
          duplicateJob.status === "published"
            ? `Phiên bản v${item.approvedVersion} của bài viết này đã được xuất bản lên kênh này rồi (External ID: ${duplicateJob.externalPostId ?? "N/A"}) — chặn đăng trùng.`
            : `Phiên bản v${item.approvedVersion} đang trong quá trình xuất bản lên kênh này.`,
        );
      }

      // 6. Validate optional calendarEntryId belongs to same workspace & contentItem
      if (params.calendarEntryId) {
        const [cal] = await tx
          .select({ id: contentCalendar.id })
          .from(contentCalendar)
          .where(
            and(
              eq(contentCalendar.workspaceId, params.workspaceId),
              eq(contentCalendar.id, params.calendarEntryId),
              eq(contentCalendar.contentItemId, item.id),
            ),
          )
          .limit(1);
        if (!cal) {
          throw new NotFoundError("Không tìm thấy lịch đăng bài tương ứng.");
        }
      }

      // 7. Fetch exact approved content version
      const [version] = await tx
        .select()
        .from(contentVersions)
        .where(
          and(
            eq(contentVersions.workspaceId, params.workspaceId),
            eq(contentVersions.contentItemId, item.id),
            eq(contentVersions.version, item.approvedVersion),
          ),
        )
        .limit(1);

      if (!version) {
        throw new NotFoundError(
          `Không tìm thấy dữ liệu nội dung của phiên bản đã duyệt v${item.approvedVersion}.`,
        );
      }

      const now = new Date();
      try {
        const [job] = await tx
          .insert(publishingJobs)
          .values({
            id: crypto.randomUUID(),
            workspaceId: params.workspaceId,
            contentItemId: item.id,
            approvedVersion: item.approvedVersion,
            calendarEntryId: params.calendarEntryId,
            integrationId: params.integrationId,
            platform: params.platform,
            executionMode: params.executionMode,
            idempotencyKey: params.idempotencyKey,
            mediaUrl: params.mediaUrl,
            status: "publishing",
            attemptCount: 1,
            maxAttempts: 3,
            createdByUserId: params.createdByUserId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        return {
          deduplicated: false as const,
          job: job!,
          itemChannel: item.channel,
          version,
        };
      } catch (error) {
        if (extractPgCode(error) === "23505") {
          throw new ConflictError(
            "Xung đột đồng thời: bài viết này đã hoặc đang được xuất bản lên kênh này.",
          );
        }
        throw error;
      }
    });
  }

  async reserveRetryAttempt(params: {
    workspaceId: string;
    jobId: string;
    overrideMediaUrl?: string | null;
  }) {
    return this.db.transaction(async (tx) => {
      // Read job first to discover parent contentItemId, then lock parent -> child consistently
      const [peek] = await tx
        .select({
          id: publishingJobs.id,
          contentItemId: publishingJobs.contentItemId,
        })
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, params.workspaceId),
            eq(publishingJobs.id, params.jobId),
          ),
        )
        .limit(1);

      if (!peek) {
        throw new NotFoundError("Không tìm thấy lệnh xuất bản.");
      }

      // 1. Lock parent content_items row FIRST
      const [item] = await tx
        .select()
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, peek.contentItemId),
          ),
        )
        .for("update")
        .limit(1);

      if (!item) {
        throw new NotFoundError("Không tìm thấy bài viết tương ứng.");
      }

      // 2. Lock child publishing_jobs row SECOND
      const [locked] = await tx
        .select()
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, params.workspaceId),
            eq(publishingJobs.id, params.jobId),
          ),
        )
        .for("update")
        .limit(1);

      if (!locked) {
        throw new NotFoundError("Không tìm thấy lệnh xuất bản.");
      }
      if (locked.status !== "failed") {
        throw new ConflictError(
          `Chỉ có thể thử lại (retry) lệnh xuất bản đang ở trạng thái 'failed' (hiện tại: '${locked.status}').`,
        );
      }
      if (locked.attemptCount >= locked.maxAttempts) {
        throw new ConflictError(
          `Lệnh xuất bản đã đạt giới hạn tối đa ${locked.maxAttempts} lần thử.`,
        );
      }
      if (!locked.integrationId) {
        throw new ConflictError("Kênh kết nối của lệnh xuất bản đã bị xóa.");
      }

      // 3. Re-verify Approval Gate & channel compatibility
      const allowedStatuses = new Set(["approved", "scheduled", "published"]);
      if (
        !allowedStatuses.has(item.status) ||
        item.approvedVersion === null ||
        item.approvedVersion !== locked.approvedVersion ||
        item.approvedVersion !== item.currentVersion
      ) {
        throw new ConflictError(
          `Không thể thử lại (retry) vì bài viết hiện ở trạng thái '${item.status}' hoặc phiên bản đã duyệt đã thay đổi (Approval Gate).`,
        );
      }

      if (!isChannelCompatibleWithPlatform(item.channel, locked.platform)) {
        throw new ValidationError(
          `Kênh nội dung '${item.channel}' không tương thích với nền tảng '${locked.platform}'.`,
        );
      }

      const [alreadyPublished] = await tx
        .select({
          id: publishingJobs.id,
          externalPostId: publishingJobs.externalPostId,
        })
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, params.workspaceId),
            eq(publishingJobs.contentItemId, locked.contentItemId),
            eq(publishingJobs.approvedVersion, locked.approvedVersion),
            eq(publishingJobs.integrationId, locked.integrationId),
            inArray(publishingJobs.status, ["publishing", "published"]),
          ),
        )
        .limit(1);

      if (alreadyPublished) {
        throw new ConflictError(
          `Phiên bản v${locked.approvedVersion} đã được xuất bản hoặc đang xử lý ở một lệnh khác (External ID: ${alreadyPublished.externalPostId ?? "N/A"}).`,
        );
      }

      const [version] = await tx
        .select()
        .from(contentVersions)
        .where(
          and(
            eq(contentVersions.workspaceId, params.workspaceId),
            eq(contentVersions.contentItemId, locked.contentItemId),
            eq(contentVersions.version, locked.approvedVersion),
          ),
        )
        .limit(1);
      if (!version) {
        throw new NotFoundError("Không tìm thấy phiên bản bài viết đã duyệt.");
      }

      const nextMediaUrl =
        params.overrideMediaUrl !== undefined
          ? params.overrideMediaUrl
          : locked.mediaUrl;
      const nextAttempt = locked.attemptCount + 1;

      try {
        const [updated] = await tx
          .update(publishingJobs)
          .set({
            status: "publishing",
            attemptCount: nextAttempt,
            mediaUrl: nextMediaUrl,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(publishingJobs.workspaceId, params.workspaceId),
              eq(publishingJobs.id, locked.id),
            ),
          )
          .returning();

        return { job: updated!, itemChannel: item.channel, version };
      } catch (error) {
        if (extractPgCode(error) === "23505") {
          throw new ConflictError(
            "Xung đột đồng thời: phiên bản này đang hoặc đã được xuất bản lên kênh này.",
          );
        }
        throw error;
      }
    });
  }

  /**
   * Releases a job stuck in 'publishing' longer than the lease window (2 minutes)
   * back to 'failed' so operators can inspect external platform state and decide whether to retry.
   */
  async recoverStalePublishingJob(
    workspaceId: string,
    jobId: string,
    staleMs = STALE_PUBLISHING_LEASE_MS,
  ) {
    return this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, workspaceId),
            eq(publishingJobs.id, jobId),
          ),
        )
        .for("update")
        .limit(1);

      if (!locked) {
        throw new NotFoundError("Không tìm thấy lệnh xuất bản.");
      }
      if (locked.status !== "publishing") {
        throw new ConflictError(
          `Lệnh xuất bản không bị treo ở trạng thái 'publishing' (hiện tại: '${locked.status}').`,
        );
      }
      const ageMs = Date.now() - locked.updatedAt.getTime();
      if (ageMs < staleMs) {
        throw new ConflictError(
          `Lệnh đang được xử lý (${Math.round(ageMs / 1000)}s). Chỉ có thể giải phóng khóa sau ${Math.round(staleMs / 1000)}s không phản hồi.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(publishingJobs)
        .set({
          status: "failed",
          lastError:
            "Quá thời gian chờ (stale lease > 2 phút) — đã giải phóng khóa an toàn. Hãy kiểm tra bài trên nền tảng đích trước khi thử lại.",
          updatedAt: now,
        })
        .where(
          and(
            eq(publishingJobs.workspaceId, workspaceId),
            eq(publishingJobs.id, locked.id),
          ),
        )
        .returning();

      return updated!;
    });
  }

  async finalizePublishingAttempt(params: {
    workspaceId: string;
    jobId: string;
    contentItemId: string;
    calendarEntryId: string | null;
    executionMode: string;
    attemptNumber: number;
    ok: boolean;
    httpStatus?: number;
    externalPostId?: string;
    externalPostUrl?: string;
    errorMessage?: string;
    summary: Record<string, unknown>;
    durationMs: number;
  }) {
    return this.db.transaction(async (tx) => {
      const now = new Date();

      // Lock parent content_items FIRST when transitioning live status (consistent lock ordering)
      if (params.ok && params.executionMode === "live") {
        await tx
          .update(contentItems)
          .set({ status: "published", updatedAt: now })
          .where(
            and(
              eq(contentItems.workspaceId, params.workspaceId),
              eq(contentItems.id, params.contentItemId),
            ),
          );

        if (params.calendarEntryId) {
          await tx
            .update(contentCalendar)
            .set({ status: "published", updatedAt: now })
            .where(
              and(
                eq(contentCalendar.workspaceId, params.workspaceId),
                eq(contentCalendar.id, params.calendarEntryId),
              ),
            );
        }
      }

      await tx.insert(publishingJobAttempts).values({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        jobId: params.jobId,
        attemptNumber: params.attemptNumber,
        status: params.ok ? "succeeded" : "failed",
        httpStatus: params.httpStatus ?? null,
        externalPostId: params.externalPostId ?? null,
        errorMessage: params.errorMessage ?? null,
        durationMs: params.durationMs,
        createdAt: now,
      });

      const [updatedJob] = await tx
        .update(publishingJobs)
        .set({
          status: params.ok ? "published" : "failed",
          externalPostId: params.ok ? (params.externalPostId ?? null) : null,
          externalPostUrl: params.ok ? (params.externalPostUrl ?? null) : null,
          lastError: params.ok ? null : (params.errorMessage ?? "Lỗi xuất bản"),
          responseSummary: params.summary,
          publishedAt: params.ok ? now : null,
          updatedAt: now,
        })
        .where(
          and(
            eq(publishingJobs.workspaceId, params.workspaceId),
            eq(publishingJobs.id, params.jobId),
          ),
        )
        .returning();

      return updatedJob!;
    });
  }

  async getOverviewMetrics(workspaceId: string) {
    const [[activeIntRow], [publishedRow], [failedRow]] = await Promise.all([
      this.db
        .select({ value: count() })
        .from(platformIntegrations)
        .where(
          and(
            eq(platformIntegrations.workspaceId, workspaceId),
            eq(platformIntegrations.status, "active"),
          ),
        ),
      this.db
        .select({ value: count() })
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, workspaceId),
            eq(publishingJobs.status, "published"),
          ),
        ),
      this.db
        .select({ value: count() })
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, workspaceId),
            eq(publishingJobs.status, "failed"),
          ),
        ),
    ]);

    return {
      activeIntegrations: Number(activeIntRow?.value ?? 0),
      publishedJobs: Number(publishedRow?.value ?? 0),
      failedJobs: Number(failedRow?.value ?? 0),
    };
  }
}
