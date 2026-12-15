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
  cmsMutationSchema,
  fetchWebsiteCmsCollections,
  mutateWebsiteCmsCollection,
} from "@/modules/integrations/website-cms-write";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; integrationId: string }>;
}

/**
 * GET /api/v1/workspaces/[workspaceId]/integrations/[integrationId]/cms-collections
 * Fetches all 8 allowlisted public collections from the connected Website CMS.
 */
export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:cms-collections:read");
    const { workspaceId, integrationId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "publishing:read");

    const data = await fetchWebsiteCmsCollections({
      workspaceId,
      integrationId,
    });
    return apiSuccess(data, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

/**
 * POST /api/v1/workspaces/[workspaceId]/integrations/[integrationId]/cms-collections
 * Human-approved create or update (PATCH) on any of the 8 allowlisted Website CMS collections.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:cms-collections:write");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, integrationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "publishing:execute",
    );

    const body = await parseJsonBody(request);
    const parsed = cmsMutationSchema.parse(body);

    const res = await mutateWebsiteCmsCollection({
      workspaceId,
      integrationId,
      actor: access.actor,
      input: parsed,
      correlationId,
    });
    return apiSuccess(res, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
