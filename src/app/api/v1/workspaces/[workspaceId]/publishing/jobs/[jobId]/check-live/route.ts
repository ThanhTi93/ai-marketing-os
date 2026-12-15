import { and, eq } from "drizzle-orm";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { NotFoundError, ValidationError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { safeHttpsRequest } from "@/core/security/ssrf";
import { getDb } from "@/database";
import { publishingJobs } from "@/database/schema";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; jobId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/publishing/jobs/[jobId]/check-live
 * Checks whether an externally published URL is still live (200-399) or deleted (404/410).
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "publishing:check_live");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, jobId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "publishing:read");

    const db = getDb();
    const [job] = await db
      .select({
        id: publishingJobs.id,
        externalPostUrl: publishingJobs.externalPostUrl,
      })
      .from(publishingJobs)
      .where(
        and(
          eq(publishingJobs.workspaceId, workspaceId),
          eq(publishingJobs.id, jobId),
        ),
      )
      .limit(1);

    if (!job) {
      throw new NotFoundError("Không tìm thấy tác vụ xuất bản trong workspace này.");
    }
    if (!job.externalPostUrl) {
      throw new ValidationError("Bản ghi này không có đường dẫn công khai để kiểm tra.");
    }

    let status = 0;
    try {
      const getRes = await safeHttpsRequest(job.externalPostUrl, {
        method: "GET",
        timeoutMs: 8_000,
        maxResponseBytes: 8_192,
      });
      status = getRes.status;
    } catch {
      return apiSuccess(
        {
          jobId: job.id,
          url: job.externalPostUrl,
          state: "unreachable" as const,
          httpStatus: 0,
          checkedAt: new Date().toISOString(),
        },
        correlationId,
      );
    }

    const state =
      status === 404 || status === 410
        ? ("deleted" as const)
        : status >= 200 && status < 400
          ? ("live" as const)
          : ("error" as const);

    return apiSuccess(
      {
        jobId: job.id,
        url: job.externalPostUrl,
        state,
        httpStatus: status,
        checkedAt: new Date().toISOString(),
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
