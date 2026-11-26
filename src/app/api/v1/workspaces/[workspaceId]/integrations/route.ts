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
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createIntegrationSchema } from "@/modules/integrations/schemas";
import { IntegrationsService } from "@/modules/integrations/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "publishing:read");

    const service = new IntegrationsService();
    const integrations = await service.listIntegrations(workspaceId);
    return apiSuccess({ integrations }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "integrations:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ quản trị viên người dùng mới được kết nối tài khoản nền tảng.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = createIntegrationSchema.parse(body);

    const service = new IntegrationsService();
    const integration = await service.createIntegration(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ integration }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
