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
import { authRateLimiter } from "@/core/security/rate-limit";
import { provisionWorkspaceMemberSchema } from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/members/provision
 * Creates a brand-new user account (email + password) and attaches it directly
 * to the workspace with the requested role (Owner/Admin only).
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, authRateLimiter, "members:provision");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "members:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể cấp tài khoản thành viên.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = provisionWorkspaceMemberSchema.parse(body);

    const service = new WorkspaceService();
    const member = await service.provisionMember(
      access.actor,
      access.roleSlug,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ member }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
