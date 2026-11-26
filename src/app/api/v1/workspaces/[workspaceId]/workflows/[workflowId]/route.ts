import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { updateWorkflowDefinitionSchema } from "@/modules/automation/schemas";
import { AutomationService } from "@/modules/automation/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; workflowId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:workflows:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, workflowId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "workflows:write",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng có quyền 'workflows:write' mới có thể cấu hình workflow.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = updateWorkflowDefinitionSchema.parse(body);

    const service = new AutomationService();
    const result = await service.updateWorkflowDefinition(
      access.actor,
      workspaceId,
      workflowId,
      parsed,
      correlationId,
    );
    return apiSuccess(result, correlationId, 200, {
      "Cache-Control": "no-store",
    });
  } catch (error) {
    return apiError(error, correlationId);
  }
}
