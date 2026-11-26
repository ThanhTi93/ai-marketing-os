import "server-only";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import { slugify } from "@/lib/utils";
import type { UserActor } from "@/types/auth";
import { chunkDocumentContent, scoreChunkRelevance } from "./chunker";
import { KnowledgeRepository } from "./repository";
import type {
  CreateCompetitorInput,
  CreateKnowledgeBaseInput,
  CreateKnowledgeDocumentInput,
  CreateOfferingInput,
  CreatePersonaInput,
  SearchKnowledgeInput,
  UpdateKnowledgeDocumentInput,
  UpsertBrandInput,
} from "./schemas";

export interface KnowledgeSearchHit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  documentVersion: number;
  knowledgeBaseId: string;
  knowledgeBaseName: string;
  content: string;
  score: number;
}

export class KnowledgeService {
  constructor(
    private readonly repo: KnowledgeRepository = new KnowledgeRepository(),
    private readonly audit: typeof recordAuditLog = recordAuditLog,
  ) {}

  async getBusinessProfile(workspaceId: string) {
    return this.repo.getBusinessProfile(workspaceId);
  }

  async upsertBrand(
    actor: UserActor,
    workspaceId: string,
    input: UpsertBrandInput,
    correlationId: string,
  ) {
    let safeWebsiteUrl: string | null = null;
    if (input.websiteUrl) {
      safeWebsiteUrl = assertSafeOutboundUrl(input.websiteUrl).toString();
    }

    const brand = await this.repo.upsertBrand(workspaceId, {
      name: input.name,
      tagline: input.tagline,
      industry: input.industry,
      websiteUrl: safeWebsiteUrl,
      description: input.description,
      usp: input.usp,
      brandVoice: input.brandVoice,
      brandGuidelines: input.brandGuidelines,
      salesPolicy: input.salesPolicy,
      customerCarePolicy: input.customerCarePolicy,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.brand_updated",
      resourceType: "brand",
      resourceId: brand.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { name: brand.name },
    });

    return brand;
  }

  async createOffering(
    actor: UserActor,
    workspaceId: string,
    input: CreateOfferingInput,
    correlationId: string,
  ) {
    const profile = await this.repo.getBusinessProfile(workspaceId);
    const created = await this.repo.createOffering(workspaceId, {
      brandId: profile.brand?.id ?? null,
      ...input,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.offering_created",
      resourceType: "offering",
      resourceId: created.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { name: created.name, type: created.type },
    });

    return created;
  }

  async deleteOffering(
    actor: UserActor,
    workspaceId: string,
    offeringId: string,
    correlationId: string,
  ) {
    const ok = await this.repo.deleteOffering(workspaceId, offeringId);
    if (!ok) throw new NotFoundError("Không tìm thấy sản phẩm/dịch vụ.");
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.offering_deleted",
      resourceType: "offering",
      resourceId: offeringId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
  }

  async createPersona(
    actor: UserActor,
    workspaceId: string,
    input: CreatePersonaInput,
    correlationId: string,
  ) {
    const created = await this.repo.createPersona(workspaceId, input);
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.persona_created",
      resourceType: "customer_persona",
      resourceId: created.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { name: created.name },
    });
    return created;
  }

  async deletePersona(
    actor: UserActor,
    workspaceId: string,
    personaId: string,
    correlationId: string,
  ) {
    const ok = await this.repo.deletePersona(workspaceId, personaId);
    if (!ok) throw new NotFoundError("Không tìm thấy Customer Persona.");
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.persona_deleted",
      resourceType: "customer_persona",
      resourceId: personaId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
  }

  async createCompetitor(
    actor: UserActor,
    workspaceId: string,
    input: CreateCompetitorInput,
    correlationId: string,
  ) {
    let safeUrl: string | null = null;
    if (input.websiteUrl) {
      safeUrl = assertSafeOutboundUrl(input.websiteUrl).toString();
    }
    const created = await this.repo.createCompetitor(workspaceId, {
      ...input,
      websiteUrl: safeUrl,
    });
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.competitor_created",
      resourceType: "competitor",
      resourceId: created.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { name: created.name },
    });
    return created;
  }

  async deleteCompetitor(
    actor: UserActor,
    workspaceId: string,
    competitorId: string,
    correlationId: string,
  ) {
    const ok = await this.repo.deleteCompetitor(workspaceId, competitorId);
    if (!ok) throw new NotFoundError("Không tìm thấy đối thủ cạnh tranh.");
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.competitor_deleted",
      resourceType: "competitor",
      resourceId: competitorId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
  }

  async listKnowledgeBases(workspaceId: string) {
    return this.repo.listKnowledgeBases(workspaceId);
  }

  async createKnowledgeBase(
    actor: UserActor,
    workspaceId: string,
    input: CreateKnowledgeBaseInput,
    correlationId: string,
  ) {
    const slug = input.slug ?? slugify(input.name);
    if (!slug || slug.length < 2) {
      throw new ValidationError("Không thể tạo slug hợp lệ cho Kho tri thức.");
    }
    const existing = await this.repo.findKnowledgeBaseBySlug(workspaceId, slug);
    if (existing) {
      throw new ConflictError(`Kho tri thức với slug '${slug}' đã tồn tại.`);
    }

    const created = await this.repo.createKnowledgeBase(workspaceId, {
      name: input.name,
      slug,
      category: input.category,
      description: input.description,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "knowledge_base.created",
      resourceType: "knowledge_base",
      resourceId: created.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { slug: created.slug, category: created.category },
    });

    return created;
  }

  async listDocuments(workspaceId: string, knowledgeBaseId?: string) {
    return this.repo.listDocuments(workspaceId, knowledgeBaseId);
  }

  async createDocument(
    actor: UserActor,
    workspaceId: string,
    input: CreateKnowledgeDocumentInput,
    correlationId: string,
  ) {
    const kb = await this.repo.findKnowledgeBaseById(
      workspaceId,
      input.knowledgeBaseId,
    );
    if (!kb) {
      throw new NotFoundError(
        "Kho tri thức không tồn tại trong workspace này.",
      );
    }

    const chunks = chunkDocumentContent(input.content);
    const created = await this.repo.createDocumentWithChunks({
      workspaceId,
      knowledgeBaseId: input.knowledgeBaseId,
      title: input.title,
      sourceType: input.sourceType,
      content: input.content,
      tags: input.tags,
      createdByUserId: actor.userId,
      chunks,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "knowledge_document.created",
      resourceType: "knowledge_document",
      resourceId: created.document.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        title: created.document.title,
        chunkCount: created.chunkCount,
      },
    });

    return created;
  }

  async updateDocument(
    actor: UserActor,
    workspaceId: string,
    documentId: string,
    input: UpdateKnowledgeDocumentInput,
    correlationId: string,
  ) {
    if (Object.keys(input).length === 0) {
      throw new ValidationError("Cần cung cấp ít nhất một trường để cập nhật.");
    }

    const chunks =
      input.content !== undefined
        ? chunkDocumentContent(input.content)
        : undefined;

    const updated = await this.repo.updateDocumentWithChunks({
      workspaceId,
      documentId,
      patch: input,
      chunks,
    });
    if (!updated) {
      throw new NotFoundError("Không tìm thấy tài liệu tri thức.");
    }

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "knowledge_document.updated",
      resourceType: "knowledge_document",
      resourceId: documentId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { version: updated.version },
    });

    return updated;
  }

  async deleteDocument(
    actor: UserActor,
    workspaceId: string,
    documentId: string,
    correlationId: string,
  ) {
    const ok = await this.repo.deleteDocument(workspaceId, documentId);
    if (!ok) throw new NotFoundError("Không tìm thấy tài liệu tri thức.");
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "knowledge_document.deleted",
      resourceType: "knowledge_document",
      resourceId: documentId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
  }

  async searchKnowledge(
    workspaceId: string,
    input: SearchKnowledgeInput,
  ): Promise<KnowledgeSearchHit[]> {
    const rows = await this.repo.loadActiveChunksForSearch(
      workspaceId,
      input.knowledgeBaseIds,
    );

    const scored: KnowledgeSearchHit[] = [];
    for (const row of rows) {
      const score = scoreChunkRelevance({
        query: input.query,
        documentTitle: row.documentTitle,
        chunkContent: row.content,
        tags: row.tags,
      });
      if (score > 0) {
        scored.push({
          chunkId: row.chunkId,
          documentId: row.documentId,
          documentTitle: row.documentTitle,
          documentVersion: row.documentVersion,
          knowledgeBaseId: row.knowledgeBaseId,
          knowledgeBaseName: row.knowledgeBaseName,
          content: row.content,
          score,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, input.limit);
  }

  /**
   * Builds factual grounding context from Business Profile & strictly assigned Knowledge Bases.
   * - Business Profile is returned separately so the engine wraps it in `<workspace_business_profile>`.
   * - Knowledge Base chunks are ONLY queried when `knowledgeSourceIds` is non-empty (least-privilege allowlist).
   */
  async buildAgentGroundingContext(params: {
    workspaceId: string;
    query: string;
    knowledgeSourceIds: readonly string[];
  }): Promise<{
    businessProfileText: string;
    knowledgeChunksText: string;
    text: string;
    hitCount: number;
  }> {
    const hasAssignedKbs = params.knowledgeSourceIds.length > 0;
    const [profile, hits] = await Promise.all([
      this.repo.getBusinessProfile(params.workspaceId),
      hasAssignedKbs && params.query.trim().length >= 2
        ? this.searchKnowledge(params.workspaceId, {
            query: params.query.slice(0, 400),
            knowledgeBaseIds: [...params.knowledgeSourceIds],
            limit: 5,
          })
        : Promise.resolve([]),
    ]);

    const profileSections: string[] = [];

    if (profile.brand) {
      const b = profile.brand;
      const g = b.brandGuidelines;
      profileSections.push(
        [
          "=== HỒ SƠ DOANH NGHIỆP & THƯƠNG HIỆU (NGUỒN SỰ THẬT) ===",
          `Thương hiệu: ${b.name}${b.industry ? ` (${b.industry})` : ""}`,
          b.tagline ? `Tagline: ${b.tagline}` : "",
          b.description ? `Mô tả doanh nghiệp: ${b.description}` : "",
          b.usp ? `USP: ${b.usp}` : "",
          b.brandVoice ? `Brand Voice: ${b.brandVoice}` : "",
          g?.tone ? `Giọng điệu: ${g.tone}` : "",
          g?.vocabularyDo?.length
            ? `Từ vựng nên dùng: ${g.vocabularyDo.join(", ")}`
            : "",
          g?.vocabularyDont?.length
            ? `Từ vựng cần tránh: ${g.vocabularyDont.join(", ")}`
            : "",
          g?.writingRules?.length
            ? `Quy tắc viết: ${g.writingRules.join("; ")}`
            : "",
          g?.complianceNotes ? `Lưu ý tuân thủ: ${g.complianceNotes}` : "",
          b.salesPolicy ? `Chính sách bán hàng: ${b.salesPolicy}` : "",
          b.customerCarePolicy ? `Chính sách CSKH: ${b.customerCarePolicy}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    }

    if (profile.offerings.length > 0) {
      const activeOfferings = profile.offerings
        .filter((o) => o.status === "active")
        .slice(0, 8);
      if (activeOfferings.length > 0) {
        profileSections.push(
          "=== SẢN PHẨM / DỊCH VỤ & BẢNG GIÁ CHÍNH THỨC ===\n" +
            activeOfferings
              .map((o) => {
                const prices =
                  o.pricingTiers.length > 0
                    ? o.pricingTiers
                        .map(
                          (t) =>
                            `${t.name}: ${t.priceVnd !== null ? `${t.priceVnd.toLocaleString("vi-VN")} VND/${t.billingCycle}` : "Liên hệ"}`,
                        )
                        .join("; ")
                    : "Chưa công bố giá";
                const feats =
                  o.features && o.features.length > 0
                    ? ` | Tính năng: ${o.features.join(", ")}`
                    : "";
                return `- [${o.type}] ${o.name}: ${o.summary}${feats} | Giá: ${prices}`;
              })
              .join("\n"),
        );
      }
    }

    if (profile.personas.length > 0) {
      profileSections.push(
        "=== CHÂN DUNG KHÁCH HÀNG MỤC TIÊU (PERSONAS) ===\n" +
          profile.personas
            .slice(0, 5)
            .map((p) => {
              const parts = [
                `- ${p.name}${p.segment ? ` (${p.segment})` : ""}`,
                p.painPoints.length ? `Nỗi đau=[${p.painPoints.join("; ")}]` : "",
                p.goals.length ? `Mục tiêu=[${p.goals.join("; ")}]` : "",
                p.objections?.length
                  ? `Từ chối thường gặp=[${p.objections.join("; ")}]`
                  : "",
                p.preferredChannels?.length
                  ? `Kênh ưu tiên=[${p.preferredChannels.join(", ")}]`
                  : "",
              ].filter(Boolean);
              return parts.join(" | ");
            })
            .join("\n"),
      );
    }

    if (profile.competitors.length > 0) {
      profileSections.push(
        "=== ĐỐI THỦ CẠNH TRANH ===\n" +
          profile.competitors
            .slice(0, 6)
            .map((c) => {
              const parts = [
                `- ${c.name}`,
                c.positioning ? `Định vị: ${c.positioning}` : "",
                c.strengths.length ? `Điểm mạnh: ${c.strengths.join(", ")}` : "",
                c.weaknesses.length ? `Điểm yếu: ${c.weaknesses.join(", ")}` : "",
                c.pricingNotes ? `Giá: ${c.pricingNotes}` : "",
              ].filter(Boolean);
              return parts.join(" | ");
            })
            .join("\n"),
      );
    }

    const businessProfileText = profileSections.join("\n\n").slice(0, 6_000);

    const knowledgeChunksText =
      hits.length > 0
        ? (
            "=== TRÍCH ĐOẠN KHO TRI THỨC LIÊN QUAN ===\n" +
            hits
              .map(
                (h, idx) =>
                  `[${idx + 1}] (${h.knowledgeBaseName} — ${h.documentTitle} v${h.documentVersion}, score=${h.score}):\n${h.content}`,
              )
              .join("\n\n")
          ).slice(0, 5_000)
        : "";

    const text = [businessProfileText, knowledgeChunksText]
      .filter(Boolean)
      .join("\n\n");

    return {
      businessProfileText,
      knowledgeChunksText,
      text,
      hitCount: hits.length,
    };
  }

  async getCounts(workspaceId: string) {
    return this.repo.getKnowledgeCounts(workspaceId);
  }
}
