import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { syncWebsiteCmsCollections } from "@/modules/integrations/website-cms-sync";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; integrationId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/integrations/[integrationId]/sync-cms
 * Pulls all public collections (excluding accounts/payments/sessions) via `?sync=1`
 * from the connected Website CMS in ONE call and upserts them into Knowledge Base.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:sync-cms");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, integrationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );

    const result = await syncWebsiteCmsCollections({
      workspaceId,
      integrationId,
      actor: access.actor,
      correlationId,
    });

    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
