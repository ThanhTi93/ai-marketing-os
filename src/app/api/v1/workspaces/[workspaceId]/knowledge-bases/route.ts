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
import { createKnowledgeBaseSchema } from "@/modules/knowledge/schemas";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "kb:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "knowledge:read");

    const service = new KnowledgeService();
    const knowledgeBases = await service.listKnowledgeBases(workspaceId);
    return apiSuccess({ knowledgeBases }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "kb:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể tạo Kho tri thức.");
    }

    const body = await parseJsonBody(request);
    const parsed = createKnowledgeBaseSchema.parse(body);

    const service = new KnowledgeService();
    const knowledgeBase = await service.createKnowledgeBase(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ knowledgeBase }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
