import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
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
import { createWorkflowRunSchema } from "@/modules/automation/schemas";
import { AutomationService } from "@/modules/automation/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:runs:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "workflows:read");

    const service = new AutomationService();
    const runs = await service.listWorkflowRuns(workspaceId);
    return apiSuccess({ runs }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:runs:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "workflows:write",
    );

    const rawBody = await parseJsonBody(request);
    const parsed = createWorkflowRunSchema.parse(rawBody);
    const headerIdemKey = extractIdempotencyKey(request);

    if (
      headerIdemKey &&
      parsed.idempotencyKey &&
      headerIdemKey !== parsed.idempotencyKey
    ) {
      throw new ValidationError(
        "Header 'Idempotency-Key' và trường 'idempotencyKey' trong body không khớp nhau.",
      );
    }

    return await executeWithIdempotency({
      request,
      workspaceId,
      routePath: "/api/v1/workspaces/[workspaceId]/workflow-runs",
      requestPayload: parsed,
      correlationId,
      execute: async () => {
        const service = new AutomationService();
        const result = await service.createWorkflowRun({
          actor: access.actor,
          workspaceId,
          input: {
            ...parsed,
            idempotencyKey: parsed.idempotencyKey ?? headerIdemKey ?? null,
          },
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
