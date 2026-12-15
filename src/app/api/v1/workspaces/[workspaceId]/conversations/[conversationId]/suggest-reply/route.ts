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
import { suggestReplySchema } from "@/modules/crm/schemas";
import { CrmService } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; conversationId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:conversations:suggest-reply");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, conversationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = suggestReplySchema.parse(body);

    const service = new CrmService();
    const result = await service.suggestConversationReply({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      conversationId,
      input: parsed,
      correlationId,
    });
    return apiSuccess(result, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
