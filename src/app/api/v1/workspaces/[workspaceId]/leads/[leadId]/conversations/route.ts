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
import { createConversationSchema } from "@/modules/crm/schemas";
import { CrmService } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; leadId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:conversations:list");
    const { workspaceId, leadId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "leads:read");

    const service = new CrmService();
    const conversations = await service.listConversationsForLead(
      workspaceId,
      leadId,
    );
    return apiSuccess({ conversations }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:conversations:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, leadId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = createConversationSchema.parse(body);

    const service = new CrmService();
    const conversation = await service.createConversation({
      actor: access.actor,
      workspaceId,
      leadId,
      input: parsed,
      correlationId,
    });
    return apiSuccess({ conversation }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
