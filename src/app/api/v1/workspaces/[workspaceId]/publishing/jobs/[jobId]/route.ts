import { and, eq } from "drizzle-orm";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ConflictError, NotFoundError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { getDb } from "@/database";
import { publishingJobs } from "@/database/schema";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; jobId: string }>;
}

/**
 * DELETE /api/v1/workspaces/[workspaceId]/publishing/jobs/[jobId]
 * Removes a finished/failed publishing job entry from the queue history (workspace-isolated).
 */
export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "publishing:delete_job");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, jobId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "publishing:execute",
    );

    const db = getDb();
    const [existing] = await db
      .select({
        id: publishingJobs.id,
        status: publishingJobs.status,
        platform: publishingJobs.platform,
        contentItemId: publishingJobs.contentItemId,
      })
      .from(publishingJobs)
      .where(
        and(
          eq(publishingJobs.workspaceId, workspaceId),
          eq(publishingJobs.id, jobId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Không tìm thấy tác vụ xuất bản trong workspace này.");
    }
    if (existing.status === "publishing") {
      throw new ConflictError(
        "Không thể xóa tác vụ đang trong quá trình xuất bản. Hãy chờ hoàn tất hoặc giải phóng khóa trước.",
      );
    }

    await db
      .delete(publishingJobs)
      .where(
        and(
          eq(publishingJobs.workspaceId, workspaceId),
          eq(publishingJobs.id, jobId),
        ),
      );

    await recordAuditLog({
      workspaceId,
      actorType: access.actor.type === "user" ? "user" : "service",
      actorId:
        access.actor.type === "user"
          ? access.actor.userId
          : access.actor.serviceAccountId,
      action: "publishing.job_deleted",
      resourceType: "publishing_job",
      resourceId: existing.id,
      correlationId,
      ipAddress: access.actor.ipAddress,
      metadata: {
        platform: existing.platform,
        previousStatus: existing.status,
        contentItemId: existing.contentItemId,
      },
    });

    return apiSuccess({ deletedId: existing.id }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
