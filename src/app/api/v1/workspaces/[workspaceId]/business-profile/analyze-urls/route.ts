import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError, ValidationError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { KnowledgeService } from "@/modules/knowledge/service";
import {
  scanPublicChannelUrl,
  synthesizeBusinessProfileSuggestion,
  type ChannelSourceType,
} from "@/modules/knowledge/url-analyzer";

export const dynamic = "force-dynamic";

const analyzeUrlsSchema = z.object({
  websiteUrl: z.string().trim().max(500).optional().or(z.literal("")),
  facebookUrl: z.string().trim().max(500).optional().or(z.literal("")),
  tiktokUrl: z.string().trim().max(500).optional().or(z.literal("")),
  saveToKnowledgeBase: z.boolean().default(false),
});

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "business-profile:analyze-urls");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng đăng nhập trực tiếp mới có quyền quét và lưu hồ sơ từ đường dẫn.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = analyzeUrlsSchema.parse(body);

    const targets: Array<{ type: ChannelSourceType; url: string }> = [];
    if (parsed.websiteUrl?.trim()) {
      targets.push({ type: "website", url: parsed.websiteUrl.trim() });
    }
    if (parsed.facebookUrl?.trim()) {
      targets.push({ type: "facebook", url: parsed.facebookUrl.trim() });
    }
    if (parsed.tiktokUrl?.trim()) {
      targets.push({ type: "tiktok", url: parsed.tiktokUrl.trim() });
    }

    if (targets.length === 0) {
      throw new ValidationError(
        "Vui lòng nhập ít nhất 1 đường dẫn (Website, Facebook Page hoặc TikTok).",
      );
    }

    const scanned = await Promise.all(
      targets.map((t) => scanPublicChannelUrl(t.type, t.url)),
    );
    const suggestion = synthesizeBusinessProfileSuggestion(scanned);

    let savedDocumentId: string | null = null;
    if (parsed.saveToKnowledgeBase) {
      const kbService = new KnowledgeService();
      const kbs = await kbService.listKnowledgeBases(workspaceId);
      let targetKbId = kbs[0]?.id;
      if (!targetKbId) {
        const createdKb = await kbService.createKnowledgeBase(
          access.actor,
          workspaceId,
          {
            name: "Kho Tri Thức Doanh Nghiệp (Mặc định)",
            category: "company",
            description: "Tài liệu tổng hợp tự động từ Website, Page và TikTok.",
          },
          correlationId,
        );
        targetKbId = createdKb.id;
      }

      const doc = await kbService.createDocument(
        access.actor,
        workspaceId,
        {
          knowledgeBaseId: targetKbId,
          title: suggestion.knowledgeDocTitle,
          sourceType: "website_import",
          content: suggestion.knowledgeDocContent,
          tags: ["auto-import", ...targets.map((t) => t.type)],
        },
        correlationId,
      );
      savedDocumentId = doc.document.id;
    }

    await recordAuditLog({
      workspaceId,
      actorType: "user",
      actorId: access.actor.userId,
      action: "business_profile.urls_analyzed",
      resourceType: "brand",
      resourceId: workspaceId,
      correlationId,
      ipAddress: access.actor.ipAddress,
      metadata: {
        urlCount: targets.length,
        okCount: scanned.filter((s) => s.status === "ok").length,
        savedDocumentId,
      },
    });

    return apiSuccess(
      {
        scanned,
        suggestion,
        savedDocumentId,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
