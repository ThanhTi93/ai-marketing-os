import { SYSTEM_ROLE_DEFINITIONS } from "@/config/permissions";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireUserActor,
} from "@/core/security/guard";
import { authRateLimiter } from "@/core/security/rate-limit";
import { verifySignedInviteToken } from "@/modules/workspaces/invite-token";
import { acceptInviteSchema } from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/workspaces/accept-invite?token=...
 * Publicly verifies an invite token so `/register?invite=...` can display
 * the target workspace name and assigned role before signup.
 */
export async function GET(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, authRateLimiter, "workspaces:inspect-invite");
    const url = new URL(request.url);
    const token = url.searchParams.get("token")?.trim() ?? "";
    if (!token) {
      throw new ValidationError("Thiếu mã mời tham gia workspace.");
    }
    const payload = verifySignedInviteToken(token);
    const roleMeta = SYSTEM_ROLE_DEFINITIONS.find(
      (r) => r.slug === payload.roleSlug,
    );

    return apiSuccess(
      {
        workspaceId: payload.workspaceId,
        workspaceName: payload.workspaceName,
        roleSlug: payload.roleSlug,
        roleName: roleMeta?.name ?? payload.roleSlug,
        expiresAt: new Date(payload.exp).toISOString(),
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}

/**
 * POST /api/v1/workspaces/accept-invite
 * Joins the currently authenticated user into the workspace encoded in the signed invite token.
 */
export async function POST(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, authRateLimiter, "workspaces:accept-invite");
    assertSameOriginForCookieAuth(request);
    const actor = await requireUserActor(request);
    const body = await parseJsonBody(request);
    const parsed = acceptInviteSchema.parse(body);

    const service = new WorkspaceService();
    const result = await service.acceptInvite(
      actor,
      parsed.token,
      correlationId,
    );
    return apiSuccess(result, correlationId, 200);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
