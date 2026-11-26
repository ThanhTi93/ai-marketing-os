import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; personaId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "personas:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, personaId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể xóa Customer Persona.");
    }

    const service = new KnowledgeService();
    await service.deletePersona(
      access.actor,
      workspaceId,
      personaId,
      correlationId,
    );
    return apiSuccess({ deleted: true, personaId }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
