import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import {
  executeWithIdempotency,
  extractIdempotencyKey,
} from "@/core/security/idempotency";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createPublishingJobSchema } from "@/modules/integrations/schemas";
import { IntegrationsService } from "@/modules/integrations/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "publishing:jobs:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "publishing:read");

    const service = new IntegrationsService();
    const jobs = await service.listPublishingJobs(workspaceId);
    return apiSuccess({ jobs }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "publishing:jobs:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "publishing:execute",
    );

    const body = await parseJsonBody(request);
    const parsed = createPublishingJobSchema.parse(body);
    const headerIdemKey = extractIdempotencyKey(request);

    return await executeWithIdempotency({
      request,
      workspaceId,
      routePath: "/api/v1/workspaces/[workspaceId]/publishing/jobs",
      requestPayload: parsed,
      correlationId,
      shouldCache: (res) => {
        const job = (res.body.data as { job?: { status?: string } } | undefined)
          ?.job;
        return job?.status === "published";
      },
      execute: async () => {
        const service = new IntegrationsService();
        const result = await service.publishContent({
          actor: access.actor,
          workspaceId,
          input: parsed,
          headerIdempotencyKey: headerIdemKey,
          correlationId,
        });
        return {
          status: result.deduplicated ? 200 : 201,
          body: {
            success: true,
            data: result,
            meta: {
              correlationId,
              timestamp: new Date().toISOString(),
            },
          },
        };
      },
    });
  } catch (error) {
    return apiError(error, correlationId);
  }
}
