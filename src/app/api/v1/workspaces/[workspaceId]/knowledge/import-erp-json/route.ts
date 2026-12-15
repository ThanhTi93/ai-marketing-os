import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import {
  extractErpRecordsFromJson,
  formatErpPropertiesToDocuments,
  normalizeErpPropertyRecord,
} from "@/modules/knowledge/erp-json-importer";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

const importErpJsonSchema = z.object({
  rawJson: z.string().trim().min(2, "Vui lòng dán nội dung JSON từ ERP.").max(2_000_000),
  sourceLabel: z.string().trim().max(80).default("ERP Nhà Đất Bán"),
});

/**
 * POST /api/v1/workspaces/[workspaceId]/knowledge/import-erp-json
 * Parses ERP real-estate / product JSON and upserts structured official records
 * into the workspace Knowledge Base so AI Marketing Director & writers can reference them immediately.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "knowledge:import-erp-json");
    assertSameOriginForCookieAuth(request);

    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );

    const rawBody = await request.json();
    const parsed = importErpJsonSchema.parse(rawBody);

    let jsonPayload: unknown;
    try {
      jsonPayload = JSON.parse(parsed.rawJson);
    } catch {
      throw new ValidationError(
        "Nội dung không phải JSON hợp lệ. Hãy copy toàn bộ nội dung từ tab Response của API.",
      );
    }

    const rawRecords = extractErpRecordsFromJson(jsonPayload);
    if (rawRecords.length === 0) {
      throw new ValidationError(
        "Không tìm thấy bản ghi sản phẩm/dữ liệu nào trong JSON vừa dán.",
      );
    }

    const normalized = rawRecords
      .slice(0, 120)
      .map((rec, idx) => normalizeErpPropertyRecord(rec, idx));

    const docs = formatErpPropertiesToDocuments({
      records: normalized,
      sourceLabel: parsed.sourceLabel,
    });

    const kbService = new KnowledgeService();
    const erpKb = await kbService.ensureNamedKnowledgeBase(workspaceId, {
      slug: "erp-products",
      name: "Danh mục Sản phẩm (ERP JSON)",
      category: "product",
      description:
        "Danh sách sản phẩm/dịch vụ đồng bộ từ JSON ERP để AI tra cứu và viết bài.",
    });

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    for (const doc of docs) {
      const res = await kbService.upsertKnowledgeDocument(
        access.actor,
        workspaceId,
        {
          knowledgeBaseId: erpKb.id,
          title: doc.title,
          sourceType: "manual",
          content: doc.content,
          tags: doc.tags,
          scope: "global",
          trustTier: "official",
          confidenceScore: 95,
          sourceKey: doc.sourceKey,
        },
        correlationId,
      );
      if (res.action === "created") createdCount++;
      else if (res.action === "updated") updatedCount++;
      else skippedCount++;
    }

    await recordAuditLog({
      workspaceId,
      actorType: access.actor.type,
      actorId:
        access.actor.type === "user"
          ? access.actor.userId
          : access.actor.serviceAccountId,
      action: "knowledge.erp_json_imported",
      resourceType: "knowledge_base",
      resourceId: erpKb.id,
      correlationId,
      ipAddress: access.actor.ipAddress,
      metadata: {
        recordsCount: normalized.length,
        documentsUpserted: createdCount + updatedCount,
        createdCount,
        updatedCount,
        skippedCount,
        sourceLabel: parsed.sourceLabel,
      },
    });

    return apiSuccess(
      {
        knowledgeBaseId: erpKb.id,
        knowledgeBaseName: erpKb.name,
        recordsCount: docs.length,
        documentsUpserted: createdCount + updatedCount,
        createdCount,
        updatedCount,
        skippedCount,
        sampleTitles: normalized.slice(0, 5).map((r) => `[${r.code}] ${r.title} — ${r.priceText}`),
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
