import { apiError, apiSuccess, extractCorrelationId } from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; contentId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/contents/[contentId]/generate-image
 * Generates (or regenerates) a real PNG banner/thumbnail for an existing content item
 * via AI Visual Designer / Thumbnail Designer and attaches `visualBrief.imageUrl`.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "contents:generate-image");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, contentId } = await context.params;
    const access = await requireWorkspaceAccess(request, workspaceId, "content:write");

    const service = createMarketingService();
    const result = await service.generateImageForContent({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      contentId,
      correlationId,
    });

    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
