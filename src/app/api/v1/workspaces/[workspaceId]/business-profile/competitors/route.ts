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
import { createCompetitorSchema } from "@/modules/knowledge/schemas";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "competitors:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể thêm đối thủ.");
    }

    const body = await parseJsonBody(request);
    const parsed = createCompetitorSchema.parse(body);

    const service = new KnowledgeService();
    const competitor = await service.createCompetitor(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ competitor }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
