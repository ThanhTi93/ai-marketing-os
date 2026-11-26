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
import { apiRateLimiter, authRateLimiter } from "@/core/security/rate-limit";
import { addWorkspaceMemberSchema } from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "members:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "members:read");

    const service = new WorkspaceService();
    const members = await service.listMembers(workspaceId);
    return apiSuccess({ members }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    // Tighter rate limit on member lookup/addition to mitigate email probing
    enforceRateLimit(request, authRateLimiter, "members:add");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "members:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể thêm thành viên.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = addWorkspaceMemberSchema.parse(body);

    const service = new WorkspaceService();
    const member = await service.addMember(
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
