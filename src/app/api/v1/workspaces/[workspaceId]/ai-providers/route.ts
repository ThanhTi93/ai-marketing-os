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
import { upsertAIProviderSchema } from "@/modules/agents/schemas";
import { AgentService } from "@/modules/agents/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "ai-providers:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "agents:read");

    const service = new AgentService();
    const providers = await service.listProviders(workspaceId);
    return apiSuccess({ providers }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "ai-providers:upsert");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể cấu hình nhà cung cấp AI.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = upsertAIProviderSchema.parse(body);

    const service = new AgentService();
    const provider = await service.upsertProvider(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ provider }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
