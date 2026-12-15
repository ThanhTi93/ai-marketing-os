import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import {
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { collectWorkspaceRealPhotoUrls } from "@/modules/video-studio/brand-media";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

/**
 * GET /api/v1/workspaces/[workspaceId]/brand-media
 * Returns real brand photo URLs harvested from the workspace's connected Facebook Page
 * and official Website for Facebook Feed / Website Article previews.
 */
export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "brand-media:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    const data = await collectWorkspaceRealPhotoUrls(workspaceId, 8);
    return apiSuccess(data, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
