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

const dynamicRowSchema = z.object({
  sku: z.string().trim().max(60),
  title: z.string().trim().min(1).max(180),
  priceText: z.string().trim().max(120).default("Liên hệ"),
  priceVnd: z.number().nullable().default(null),
  description: z.string().trim().max(1200).default(""),
  imageUrls: z.array(z.string().trim()).max(6).default([]),
  attributes: z.record(z.string(), z.string()).default({}),
});

const importOfferingsJsonSchema = z.object({
  rawJson: z.string().trim().max(2_000_000).optional(),
  rows: z.array(dynamicRowSchema).max(120).optional(),
  defaultType: z.enum(["product", "service"]).default("product"),
});

/**
 * POST /api/v1/workspaces/[workspaceId]/business-profile/offerings/import-json
 * Parses product/real-estate JSON directly into `offerings` (Business Profile Products)
 * and syncs them into the workspace Knowledge Base, replacing duplicates by SKU/name.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "offerings:import-json");
    assertSameOriginForCookieAuth(request);

    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng mới có thể import sản phẩm từ JSON.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = importOfferingsJsonSchema.parse(body);

    const service = new KnowledgeService();
    const result = await service.importOfferingsFromErpJson(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );

    return apiSuccess(result, correlationId, 200);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
