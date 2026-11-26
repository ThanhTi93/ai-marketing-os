import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import { hasPermission } from "@/config/permissions";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createContentSchema } from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:contents:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    const service = createMarketingService();
    const contents = await service.listContents(workspaceId);
    return apiSuccess({ contents }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:contents:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const body = await parseJsonBody(request);
    const parsed = createContentSchema.parse(body);

    if (
      parsed.mode === "ai" &&
      !hasPermission(access.permissions, "agents:execute")
    ) {
      throw new ForbiddenError(
        "Thiếu quyền 'agents:execute' để sinh nội dung bằng AI.",
      );
    }

    const service = createMarketingService();
    const created = await service.createContent({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      input: parsed,
      correlationId,
    });
    return apiSuccess(created, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
