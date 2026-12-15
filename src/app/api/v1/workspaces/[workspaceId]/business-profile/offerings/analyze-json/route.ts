import { z } from "zod";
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
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

const analyzeOfferingsJsonSchema = z.object({
  rawJson: z
    .string()
    .trim()
    .min(2, "Vui lòng chọn file JSON hoặc dán nội dung JSON.")
    .max(2_000_000),
  referenceImageDataUrl: z
    .string()
    .max(8_000_000, "Ảnh detail quá lớn (tối đa ~6MB).")
    .optional()
    .nullable(),
});

/**
 * POST /api/v1/workspaces/[workspaceId]/business-profile/offerings/analyze-json
 * Dynamically inspects arbitrary product/service JSON fields (using AI + heuristic fallback)
 * and returns Vietnamese column labels + normalized preview rows with duplicate status.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "offerings:analyze-json");
    assertSameOriginForCookieAuth(request);

    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng mới có thể phân tích file JSON sản phẩm.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = analyzeOfferingsJsonSchema.parse(body);

    const service = new KnowledgeService();
    const result = await service.analyzeOfferingsJson(
      workspaceId,
      parsed.rawJson,
      parsed.referenceImageDataUrl,
    );

    return apiSuccess(result, correlationId, 200);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
