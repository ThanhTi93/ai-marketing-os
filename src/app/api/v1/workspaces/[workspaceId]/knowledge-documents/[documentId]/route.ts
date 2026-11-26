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
import { updateKnowledgeDocumentSchema } from "@/modules/knowledge/schemas";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; documentId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "kb-docs:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, documentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể sửa tài liệu tri thức.");
    }

    const body = await parseJsonBody(request);
    const parsed = updateKnowledgeDocumentSchema.parse(body);

    const service = new KnowledgeService();
    const document = await service.updateDocument(
      access.actor,
      workspaceId,
      documentId,
      parsed,
      correlationId,
    );
    return apiSuccess({ document }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "kb-docs:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, documentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể xóa tài liệu tri thức.");
    }

    const service = new KnowledgeService();
    await service.deleteDocument(
      access.actor,
      workspaceId,
      documentId,
      correlationId,
    );
    return apiSuccess({ deleted: true, documentId }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
