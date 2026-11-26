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
import { createKnowledgeDocumentSchema } from "@/modules/knowledge/schemas";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "kb-docs:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "knowledge:read");

    const url = new URL(request.url);
    const knowledgeBaseId =
      url.searchParams.get("knowledgeBaseId")?.trim() || undefined;

    const service = new KnowledgeService();
    const documents = await service.listDocuments(workspaceId, knowledgeBaseId);
    return apiSuccess({ documents }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "kb-docs:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể thêm tài liệu tri thức.");
    }

    const body = await parseJsonBody(request);
    const parsed = createKnowledgeDocumentSchema.parse(body);

    const service = new KnowledgeService();
    const created = await service.createDocument(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess(created, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
