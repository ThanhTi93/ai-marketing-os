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
import {
  cmsAiReviseSchema,
  generateAiWebsiteCmsPatch,
} from "@/modules/integrations/website-cms-write";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; integrationId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/integrations/[integrationId]/cms-collections/ai-revise
 * Hands off an existing Website CMS record + user instruction to AI Website Manager
 * to draft updated fields for human Approval Gate review before PATCHing the live DB.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:cms-ai-revise");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, integrationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const body = await parseJsonBody(request);
    const parsed = cmsAiReviseSchema.parse(body);

    const result = await generateAiWebsiteCmsPatch({
      workspaceId,
      integrationId,
      actor: access.actor,
      actorPermissions: access.permissions,
      input: parsed,
      correlationId,
    });
    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
