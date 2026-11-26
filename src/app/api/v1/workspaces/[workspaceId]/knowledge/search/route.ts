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
import { searchKnowledgeSchema } from "@/modules/knowledge/schemas";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "kb:search");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "knowledge:read");

    const body = await parseJsonBody(request);
    const parsed = searchKnowledgeSchema.parse(body);

    const service = new KnowledgeService();
    const hits = await service.searchKnowledge(workspaceId, parsed);
    return apiSuccess({ hits, total: hits.length }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
