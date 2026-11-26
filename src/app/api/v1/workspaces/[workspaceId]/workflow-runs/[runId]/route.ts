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
import { apiRateLimiter } from "@/core/security/rate-limit";
import { updateWorkflowRunSchema } from "@/modules/automation/schemas";
import { AutomationService } from "@/modules/automation/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; runId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:runs:detail");
    const { workspaceId, runId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "workflows:read");

    const service = new AutomationService();
    const run = await service.getWorkflowRun(workspaceId, runId);
    return apiSuccess({ run }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:runs:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, runId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "workflows:write",
    );

    const body = await parseJsonBody(request);
    const parsed = updateWorkflowRunSchema.parse(body);

    const service = new AutomationService();
    const run = await service.updateWorkflowRun({
      actor: access.actor,
      workspaceId,
      runId,
      input: parsed,
      correlationId,
    });
    return apiSuccess({ run }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
