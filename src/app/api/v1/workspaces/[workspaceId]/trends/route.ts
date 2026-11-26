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
import {
  createTrendSchema,
  runTrendDiscoverySchema,
} from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:trends:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    const service = createMarketingService();
    const trends = await service.listTrends(workspaceId);
    return apiSuccess({ trends }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:trends:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const body = (await parseJsonBody(request)) as Record<string, unknown>;
    const service = createMarketingService();

    if (body?.mode === "ai") {
      if (!hasPermission(access.permissions, "agents:execute")) {
        throw new ForbiddenError(
          "Thiếu quyền 'agents:execute' để chạy AI Trend Hunter.",
        );
      }
      const parsed = runTrendDiscoverySchema.parse(body);
      const result = await service.runTrendDiscovery({
        actor: access.actor,
        actorPermissions: access.permissions,
        workspaceId,
        input: parsed,
        correlationId,
      });
      return apiSuccess(result, correlationId, 201);
    }

    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng mới có thể thêm xu hướng thủ công.",
      );
    }
    const parsed = createTrendSchema.parse(body);
    const trend = await service.createTrend(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ trend }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
