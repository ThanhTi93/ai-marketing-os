import "server-only";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import {
  cosineSimilarity,
  generateChunkEmbeddingsBatch,
  generateGeminiEmbedding,
} from "@/core/ai/embeddings";
import { logger } from "@/lib/logger";
import { recordAuditLog } from "@/core/security/audit";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import type { KnowledgeScope, KnowledgeTrustTier } from "@/database/schema";
import { slugify } from "@/lib/utils";
import type { RequestActor, UserActor } from "@/types/auth";
import {
  getCachedBusinessProfile,
  invalidateWorkspaceKnowledgeCache,
  setCachedBusinessProfile,
} from "./cache";
import {
  chunkDocumentContent,
  computeContentHash,
  computeJaccardTokenSimilarity,
  computeTrustAndDecayMultiplier,
  extractPreFilterKeywords,
  scoreChunkRelevance,
} from "./chunker";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/core/security/encryption";
import { getDb } from "@/database";
import { aiProviders } from "@/database/schema";
import { getEnv } from "@/lib/env";
import {
  analyzeDynamicJsonCatalog,
  findTopMatchingErpProducts,
  type DynamicJsonPreviewRow,
} from "./erp-json-importer";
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
  scope: KnowledgeScope;
  trustTier: KnowledgeTrustTier;
  confidenceScore: number;
}

export interface UpsertKnowledgeInput {
  knowledgeBaseId: string;
  title: string;
  sourceType: string;
  content: string;
  tags: string[];
  scope?: KnowledgeScope;
  targetDepartment?: string | null;
  targetAgentId?: string | null;
  trustTier?: KnowledgeTrustTier;
  confidenceScore?: number;
  sourceKey?: string | null;
  createdByAgentId?: string | null;
  expiresAt?: Date | null;
}

export interface UpsertKnowledgeResult {
  action: "created" | "updated" | "skipped";
  reason: string;
  documentId: string;
  version: number;
  similarity: number;
}

const SKIP_SIMILARITY_THRESHOLD = 0.85;
const UPDATE_SIMILARITY_THRESHOLD = 0.55;

function actorAuditFields(actor: RequestActor) {
  if (actor.type === "user") {
    return {
      actorType: "user" as const,
      actorId: actor.userId,
      createdByUserId: actor.userId,
      ipAddress: actor.ipAddress,
    };
  }
  return {
    actorType: "service" as const,
    actorId: actor.serviceAccountId,
    createdByUserId: null,
    ipAddress: actor.ipAddress,
  };
}

export class KnowledgeService {
  constructor(
    private readonly repo: KnowledgeRepository = new KnowledgeRepository(),
    private readonly audit: typeof recordAuditLog = recordAuditLog,
  ) { }

  async getBusinessProfile(
    workspaceId: string,
    options?: { bypassCache?: boolean },
  ) {
    if (!options?.bypassCache) {
      const cached = getCachedBusinessProfile<
        Awaited<ReturnType<KnowledgeRepository["getBusinessProfile"]>>
      >(workspaceId);
      if (cached) return cached;
    }

    const profile = await this.repo.getBusinessProfile(workspaceId);
    setCachedBusinessProfile(workspaceId, profile);
    return profile;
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
    invalidateWorkspaceKnowledgeCache(workspaceId);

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
    invalidateWorkspaceKnowledgeCache(workspaceId);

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

  async analyzeOfferingsJson(
    workspaceId: string,
    rawJson: string,
    referenceImageDataUrl?: string | null,
  ) {
    let jsonPayload: unknown;
    try {
      jsonPayload = JSON.parse(rawJson);
    } catch {
      throw new ValidationError(
        "Nội dung file không phải JSON hợp lệ. Vui lòng kiểm tra lại.",
      );
    }

    let geminiKey: string | null = null;
    let openaiKey: string | null = null;
    let anthropicKey: string | null = null;
    try {
      const db = getDb();
      const rows = await db
        .select({
          provider: aiProviders.provider,
          encryptedApiKey: aiProviders.encryptedApiKey,
          status: aiProviders.status,
        })
        .from(aiProviders)
        .where(eq(aiProviders.workspaceId, workspaceId));
      const masterKey = getEnv().ENCRYPTION_MASTER_KEY;
      const geminiMatch = rows.find(
        (r) => r.provider === "gemini" && r.status === "active" && r.encryptedApiKey,
      );
      const openaiMatch = rows.find(
        (r) => r.provider === "openai" && r.status === "active" && r.encryptedApiKey,
      );
      const anthropicMatch = rows.find(
        (r) => r.provider === "anthropic" && r.status === "active" && r.encryptedApiKey,
      );
      geminiKey = geminiMatch?.encryptedApiKey
        ? decryptSecret(geminiMatch.encryptedApiKey, masterKey)
        : null;
      openaiKey = openaiMatch?.encryptedApiKey
        ? decryptSecret(openaiMatch.encryptedApiKey, masterKey)
        : null;
      anthropicKey = anthropicMatch?.encryptedApiKey
        ? decryptSecret(anthropicMatch.encryptedApiKey, masterKey)
        : null;
    } catch {
      geminiKey = null;
      openaiKey = null;
      anthropicKey = null;
    }

    const analyzed = await analyzeDynamicJsonCatalog({
      payload: jsonPayload,
      geminiKey,
      openaiKey,
      anthropicKey,
      referenceImageDataUrl,
    });
    if (analyzed.rows.length === 0) {
      throw new ValidationError(
        "Không tìm thấy dữ liệu sản phẩm/dịch vụ nào trong file JSON.",
      );
    }

    const profile = await this.repo.getBusinessProfile(workspaceId);
    const existingSkus = new Set(
      profile.offerings.map((o) => o.sku.trim().toLowerCase()).filter(Boolean),
    );
    const existingNames = new Set(
      profile.offerings.map((o) => o.name.trim().toLowerCase()).filter(Boolean),
    );

    const previewRows = analyzed.rows.map((row) => ({
      ...row,
      existingStatus:
        (row.sku && existingSkus.has(row.sku.toLowerCase())) ||
        existingNames.has(row.title.toLowerCase())
          ? ("update" as const)
          : ("new" as const),
    }));

    return {
      columns: analyzed.columns,
      rows: previewRows,
      totalCount: previewRows.length,
      analyzedBy: analyzed.analyzedBy,
      imageUsedInAi: analyzed.imageUsedInAi,
      aiStatusReason: analyzed.aiStatusReason,
    };
  }

  async importOfferingsFromErpJson(
    actor: UserActor,
    workspaceId: string,
    input: {
      rawJson?: string;
      rows?: DynamicJsonPreviewRow[];
      defaultType: "product" | "service";
    },
    correlationId: string,
  ) {
    let sourceRows: DynamicJsonPreviewRow[] = [];

    if (input.rows && input.rows.length > 0) {
      sourceRows = input.rows.slice(0, 120);
    } else if (input.rawJson) {
      const analyzed = await this.analyzeOfferingsJson(
        workspaceId,
        input.rawJson,
      );
      sourceRows = analyzed.rows;
    } else {
      throw new ValidationError(
        "Vui lòng chọn file JSON hoặc phân tích dữ liệu trước khi lưu.",
      );
    }

    // Deduplicate by SKU or normalized title (keep latest)
    const deduped = new Map<string, DynamicJsonPreviewRow>();
    for (const item of sourceRows) {
      const key =
        item.sku && !/^SP-\d+$/i.test(item.sku)
          ? item.sku.toLowerCase()
          : item.title.toLowerCase();
      deduped.set(key, item);
    }

    const profile = await this.repo.getBusinessProfile(workspaceId);
    const existingBySku = new Map<string, string>();
    const existingByName = new Map<string, string>();
    for (const off of profile.offerings) {
      if (off.sku?.trim()) {
        existingBySku.set(off.sku.trim().toLowerCase(), off.id);
      }
      existingByName.set(off.name.trim().toLowerCase(), off.id);
    }

    let createdCount = 0;
    let updatedCount = 0;

    for (const item of deduped.values()) {
      const sku = item.sku.slice(0, 60);
      const name = item.title.slice(0, 140);
      const attrEntries = Object.entries(item.attributes).filter(
        ([, v]) => Boolean(v && v.trim()),
      );
      const summaryParts = [
        `Giá: ${item.priceText}`,
        ...attrEntries.map(([k, v]) => `${k}: ${v}`),
        item.description,
      ].filter(Boolean);
      const summary = summaryParts.join(" • ").slice(0, 2000);

      const features = [
        `Giá bán: ${item.priceText}`,
        ...attrEntries.map(([k, v]) => `${k}: ${v}`),
        item.imageUrls.length > 0
          ? `Ảnh sản phẩm: ${item.imageUrls.join(", ")}`
          : "",
      ].filter(Boolean);

      const pricingTiers =
        item.priceVnd && item.priceVnd > 0
          ? [
              {
                name: "Giá niêm yết",
                priceVnd: item.priceVnd,
                billingCycle: "một lần",
                notes: "",
              },
            ]
          : [];

      const existingId =
        existingBySku.get(sku.toLowerCase()) ??
        existingByName.get(name.toLowerCase());

      if (existingId) {
        await this.repo.updateOffering(workspaceId, existingId, {
          type: input.defaultType,
          name,
          sku,
          summary,
          features,
          pricingTiers,
        });
        updatedCount++;
      } else {
        const created = await this.repo.createOffering(workspaceId, {
          brandId: profile.brand?.id ?? null,
          type: input.defaultType,
          name,
          sku,
          summary,
          features,
          pricingTiers,
          targetAudience: "",
          status: "active",
        });
        existingBySku.set(sku.toLowerCase(), created.id);
        existingByName.set(name.toLowerCase(), created.id);
        createdCount++;
      }
    }

    invalidateWorkspaceKnowledgeCache(workspaceId);
    const refreshed = await this.repo.getBusinessProfile(workspaceId);

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "business_profile.offerings_imported_json",
      resourceType: "offering",
      resourceId: profile.brand?.id ?? workspaceId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        recordsCount: deduped.size,
        createdCount,
        updatedCount,
      },
    });

    return {
      recordsCount: deduped.size,
      createdCount,
      updatedCount,
      offerings: refreshed.offerings,
    };
  }

  async deleteOffering(
    actor: UserActor,
    workspaceId: string,
    offeringId: string,
    correlationId: string,
  ) {
    const ok = await this.repo.deleteOffering(workspaceId, offeringId);
    if (!ok) throw new NotFoundError("Không tìm thấy sản phẩm/dịch vụ.");
    invalidateWorkspaceKnowledgeCache(workspaceId);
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
    invalidateWorkspaceKnowledgeCache(workspaceId);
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
    invalidateWorkspaceKnowledgeCache(workspaceId);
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
    invalidateWorkspaceKnowledgeCache(workspaceId);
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
    invalidateWorkspaceKnowledgeCache(workspaceId);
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

  /**
   * Idempotently ensures a canonical Knowledge Base exists by slug
   * (e.g., `company-core-knowledge` vs `web-intelligence`) so automated jobs
   * never mis-target `kbs[0]` when users create new KBs.
   */
  async ensureNamedKnowledgeBase(
    workspaceId: string,
    spec: { slug: string; name: string; category: string; description: string },
  ) {
    const existing = await this.repo.findKnowledgeBaseBySlug(
      workspaceId,
      spec.slug,
    );
    if (existing) return existing;

    try {
      return await this.repo.createKnowledgeBase(workspaceId, spec);
    } catch (err) {
      // Handle race condition when two parallel jobs create the same slug simultaneously
      const retried = await this.repo.findKnowledgeBaseBySlug(
        workspaceId,
        spec.slug,
      );
      if (retried) return retried;
      throw err;
    }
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
    input: Omit<
      CreateKnowledgeDocumentInput,
      "scope" | "trustTier" | "confidenceScore"
    > &
      Partial<
        Pick<
          CreateKnowledgeDocumentInput,
          "scope" | "trustTier" | "confidenceScore"
        >
      >,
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

    const rawChunks = chunkDocumentContent(input.content);
    const embeddings = await generateChunkEmbeddingsBatch(
      rawChunks.map((c) => c.content),
    );
    const chunks = rawChunks.map((c, idx) => ({
      ...c,
      embedding: embeddings[idx] ?? null,
    }));
    const contentHash = computeContentHash(input.content);
    const created = await this.repo.createDocumentWithChunks({
      workspaceId,
      knowledgeBaseId: input.knowledgeBaseId,
      title: input.title,
      sourceType: input.sourceType,
      content: input.content,
      tags: input.tags,
      scope: input.scope ?? "global",
      targetDepartment: input.targetDepartment ?? null,
      targetAgentId: input.targetAgentId ?? null,
      trustTier: input.trustTier ?? "official",
      confidenceScore: input.confidenceScore ?? 90,
      sourceKey: input.sourceKey ?? null,
      contentHash,
      createdByUserId: actor.userId,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      chunks,
    });
    invalidateWorkspaceKnowledgeCache(workspaceId);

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
        scope: created.document.scope,
        trustTier: created.document.trustTier,
      },
    });

    return created;
  }


  /**
   * Smart Deduplicating Upsert for Automated & Multi-Agent Learning (supports both User and Service Account actors):
   * 1. Exact SHA-256 contentHash match -> SKIP (zero DB churn).
   * 2. Deterministic sourceKey match -> SKIP if similarity >= 0.96, else UPDATE atomically (version++).
   * 3. Lexical/Semantic Jaccard check against recent docs ->
   *    - >= 0.85 -> SKIP (already known)
   *    - >= 0.55 with same sourceType -> UPDATE existing topic
   *    - < 0.55 -> INSERT new document
   */
  async upsertKnowledgeDocument(
    actor: RequestActor,
    workspaceId: string,
    input: UpsertKnowledgeInput,
    correlationId: string,
  ): Promise<UpsertKnowledgeResult> {
    const kb = await this.repo.findKnowledgeBaseById(
      workspaceId,
      input.knowledgeBaseId,
    );
    if (!kb) {
      throw new NotFoundError(
        "Kho tri thức không tồn tại trong workspace này.",
      );
    }

    const contentHash = computeContentHash(input.content);
    const normalizedSourceKey = input.sourceKey?.trim().toLowerCase() || null;
    const auditInfo = actorAuditFields(actor);

    // 1. Exact content hash deduplication
    const exactMatch = await this.repo.findDocumentByContentHash(
      workspaceId,
      input.knowledgeBaseId,
      contentHash,
    );
    if (exactMatch) {
      return {
        action: "skipped",
        reason: "exact_content_hash_match",
        documentId: exactMatch.id,
        version: exactMatch.version,
        similarity: 1,
      };
    }

    // 2. Deterministic sourceKey upsert (e.g., website:www.daykemit.edu.vn or web-news:lap-trinh)
    if (normalizedSourceKey) {
      const keyedDoc = await this.repo.findDocumentBySourceKey(
        workspaceId,
        input.knowledgeBaseId,
        normalizedSourceKey,
      );
      if (keyedDoc) {
        const sim = computeJaccardTokenSimilarity(
          keyedDoc.content,
          input.content,
        );
        if (sim >= 0.96) {
          return {
            action: "skipped",
            reason: "source_key_unchanged",
            documentId: keyedDoc.id,
            version: keyedDoc.version,
            similarity: Number(sim.toFixed(3)),
          };
        }

        const chunks = chunkDocumentContent(input.content);
        const updated = await this.repo.updateDocumentWithChunks({
          workspaceId,
          documentId: keyedDoc.id,
          patch: {
            title: input.title,
            content: input.content,
            tags: input.tags,
            scope: input.scope ?? keyedDoc.scope,
            targetDepartment:
              input.targetDepartment !== undefined
                ? input.targetDepartment
                : keyedDoc.targetDepartment,
            targetAgentId:
              input.targetAgentId !== undefined
                ? input.targetAgentId
                : keyedDoc.targetAgentId,
            trustTier: input.trustTier ?? keyedDoc.trustTier,
            confidenceScore:
              input.confidenceScore ?? keyedDoc.confidenceScore,
            contentHash,
            expiresAt:
              input.expiresAt !== undefined
                ? input.expiresAt
                : keyedDoc.expiresAt,
          },
          chunks,
        });
        invalidateWorkspaceKnowledgeCache(workspaceId);

        await this.audit({
          workspaceId,
          actorType: auditInfo.actorType,
          actorId: auditInfo.actorId,
          action: "knowledge_document.upserted_update",
          resourceType: "knowledge_document",
          resourceId: keyedDoc.id,
          correlationId,
          ipAddress: auditInfo.ipAddress,
          metadata: {
            sourceKey: normalizedSourceKey,
            version: updated?.version ?? keyedDoc.version + 1,
            similarity: Number(sim.toFixed(3)),
          },
        });

        return {
          action: "updated",
          reason: "source_key_refreshed",
          documentId: keyedDoc.id,
          version: updated?.version ?? keyedDoc.version + 1,
          similarity: Number(sim.toFixed(3)),
        };
      }
    }

    // 3. Semantic/Lexical Jaccard check against recent active documents in the same KB
    const recentDocs = await this.repo.listRecentActiveDocsForDedup(
      workspaceId,
      input.knowledgeBaseId,
      40,
    );

    let bestDoc: (typeof recentDocs)[number] | null = null;
    let bestSim = 0;
    for (const candidate of recentDocs) {
      const sim = computeJaccardTokenSimilarity(
        `${candidate.title}\n${candidate.content}`,
        `${input.title}\n${input.content}`,
      );
      if (sim > bestSim) {
        bestSim = sim;
        bestDoc = candidate;
      }
    }

    if (bestDoc && bestSim >= SKIP_SIMILARITY_THRESHOLD) {
      return {
        action: "skipped",
        reason: "high_similarity_duplicate",
        documentId: bestDoc.id,
        version: bestDoc.version,
        similarity: Number(bestSim.toFixed(3)),
      };
    }

    if (
      bestDoc &&
      bestSim >= UPDATE_SIMILARITY_THRESHOLD &&
      bestDoc.sourceType === input.sourceType
    ) {
      const chunks = chunkDocumentContent(input.content);
      const updated = await this.repo.updateDocumentWithChunks({
        workspaceId,
        documentId: bestDoc.id,
        patch: {
          title: input.title,
          content: input.content,
          tags: input.tags,
          sourceKey: normalizedSourceKey ?? bestDoc.sourceKey,
          contentHash,
          confidenceScore: input.confidenceScore,
          expiresAt: input.expiresAt,
        },
        chunks,
      });
      invalidateWorkspaceKnowledgeCache(workspaceId);

      await this.audit({
        workspaceId,
        actorType: auditInfo.actorType,
        actorId: auditInfo.actorId,
        action: "knowledge_document.upserted_merge",
        resourceType: "knowledge_document",
        resourceId: bestDoc.id,
        correlationId,
        ipAddress: auditInfo.ipAddress,
        metadata: {
          version: updated?.version ?? bestDoc.version + 1,
          similarity: Number(bestSim.toFixed(3)),
        },
      });

      return {
        action: "updated",
        reason: "similar_topic_merged",
        documentId: bestDoc.id,
        version: updated?.version ?? bestDoc.version + 1,
        similarity: Number(bestSim.toFixed(3)),
      };
    }

    // 4. Insert genuinely new document (with dense Gemini embeddings when available)
    const rawNewChunks = chunkDocumentContent(input.content);
    const newEmbeddings = await generateChunkEmbeddingsBatch(
      rawNewChunks.map((c) => c.content),
    );
    const chunks = rawNewChunks.map((c, idx) => ({
      ...c,
      embedding: newEmbeddings[idx] ?? null,
    }));
    const created = await this.repo.createDocumentWithChunks({
      workspaceId,
      knowledgeBaseId: input.knowledgeBaseId,
      title: input.title,
      sourceType: input.sourceType,
      content: input.content,
      tags: input.tags,
      scope: input.scope ?? "global",
      targetDepartment: input.targetDepartment ?? null,
      targetAgentId: input.targetAgentId ?? null,
      trustTier: input.trustTier ?? "curated",
      confidenceScore: input.confidenceScore ?? 80,
      sourceKey: normalizedSourceKey,
      contentHash,
      createdByUserId: auditInfo.createdByUserId,
      createdByAgentId: input.createdByAgentId ?? null,
      expiresAt: input.expiresAt ?? null,
      chunks,
    });
    invalidateWorkspaceKnowledgeCache(workspaceId);

    await this.audit({
      workspaceId,
      actorType: auditInfo.actorType,
      actorId: auditInfo.actorId,
      action: "knowledge_document.upserted_create",
      resourceType: "knowledge_document",
      resourceId: created.document.id,
      correlationId,
      ipAddress: auditInfo.ipAddress,
      metadata: {
        title: created.document.title,
        scope: created.document.scope,
        trustTier: created.document.trustTier,
        sourceKey: normalizedSourceKey,
      },
    });

    return {
      action: "created",
      reason: "new_knowledge_ingested",
      documentId: created.document.id,
      version: created.document.version,
      similarity: Number(bestSim.toFixed(3)),
    };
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
      patch: {
        title: input.title,
        content: input.content,
        tags: input.tags,
        status: input.status,
        scope: input.scope,
        targetDepartment: input.targetDepartment,
        targetAgentId: input.targetAgentId,
        trustTier: input.trustTier,
        confidenceScore: input.confidenceScore,
        contentHash:
          input.content !== undefined
            ? computeContentHash(input.content)
            : undefined,
        expiresAt:
          input.expiresAt !== undefined
            ? input.expiresAt
              ? new Date(input.expiresAt)
              : null
            : undefined,
      },
      chunks,
    });
    if (!updated) {
      throw new NotFoundError("Không tìm thấy tài liệu tri thức.");
    }
    invalidateWorkspaceKnowledgeCache(workspaceId);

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
    invalidateWorkspaceKnowledgeCache(workspaceId);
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

  async cleanupExpiredKnowledge(workspaceId: string): Promise<number> {
    const archived = await this.repo.archiveExpiredDocuments(workspaceId);
    if (archived > 0) {
      invalidateWorkspaceKnowledgeCache(workspaceId);
    }
    return archived;
  }

  async searchKnowledge(
    workspaceId: string,
    input: Partial<SearchKnowledgeInput> & { query: string; limit: number },
  ): Promise<KnowledgeSearchHit[]> {
    const queryKeywords = extractPreFilterKeywords(input.query, 6);
    const [rows, queryVector] = await Promise.all([
      this.repo.loadActiveChunksForSearch({
        workspaceId,
        knowledgeBaseIds: input.knowledgeBaseIds,
        agentId: input.agentId,
        department: input.department,
        queryKeywords,
        minConfidence: input.minConfidence ?? 25,
        includeUnverifiedWeb: input.includeUnverifiedWeb ?? true,
        limit: 250,
      }),
      generateGeminiEmbedding({
        text: input.query,
        taskType: "RETRIEVAL_QUERY",
      }),
    ]);

    const now = new Date();
    const scored: KnowledgeSearchHit[] = [];
    for (const row of rows) {
      const lexicalScore = scoreChunkRelevance({
        query: input.query,
        documentTitle: row.documentTitle,
        chunkContent: row.content,
        tags: row.tags,
      });

      const chunkVec = Array.isArray(row.embedding) ? row.embedding : null;
      const semanticScore =
        queryVector && chunkVec
          ? cosineSimilarity(queryVector, chunkVec) * 100
          : 0;

      // Hybrid Lexical + Semantic Vector blending:
      // - Both signals present: 55% lexical + 45% semantic cosine
      // - Pure semantic match (synonyms with zero exact words): 85% semantic if >= 55
      const baseScore =
        lexicalScore > 0 && semanticScore > 0
          ? lexicalScore * 0.55 + semanticScore * 0.45
          : lexicalScore > 0
            ? lexicalScore
            : semanticScore >= 55
              ? semanticScore * 0.85
              : 0;

      if (baseScore <= 0) continue;

      const multiplier = computeTrustAndDecayMultiplier({
        trustTier: row.trustTier,
        confidenceScore: row.confidenceScore,
        updatedAt: row.updatedAt,
        usefulRetrievalCount: row.usefulRetrievalCount,
        now,
      });

      const finalScore = Math.min(100, Math.round(baseScore * multiplier));
      if (finalScore > 0) {
        scored.push({
          chunkId: row.chunkId,
          documentId: row.documentId,
          documentTitle: row.documentTitle,
          documentVersion: row.documentVersion,
          knowledgeBaseId: row.knowledgeBaseId,
          knowledgeBaseName: row.knowledgeBaseName,
          content: row.content,
          score: finalScore,
          scope: row.scope ?? "global",
          trustTier: row.trustTier ?? "official",
          confidenceScore: row.confidenceScore ?? 90,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const topHits = scored.slice(0, input.limit);

    // Non-blocking telemetry: record useful retrievals for decay/ranking feedback
    if (
      topHits.length > 0 &&
      typeof this.repo.recordDocumentRetrievals === "function"
    ) {
      this.repo
        .recordDocumentRetrievals(
          workspaceId,
          topHits.map((h) => h.documentId),
        )
        .catch((err) => {
          logger.warn("Failed to record knowledge retrieval telemetry", {
            workspaceId,
            err,
          });
        });
    }

    return topHits;
  }

  async findTopMatchingProductDocuments(
    workspaceId: string,
    commandText: string,
    limit = 5,
  ) {
    const [profile, docs] = await Promise.all([
      this.getBusinessProfile(workspaceId, { bypassCache: true }),
      this.repo.listDocuments(workspaceId),
    ]);

    const offeringCandidates = profile.offerings
      .filter((o) => o.status === "active")
      .map((o) => ({
        id: o.id,
        sku: o.sku,
        title: o.sku ? `[${o.sku}] ${o.name}` : o.name,
        content: [
          o.summary,
          ...(o.pricingTiers ?? []).map((t) =>
            t.priceVnd !== null
              ? `Giá bán: ${t.priceVnd.toLocaleString("vi-VN")} đ`
              : "",
          ),
          ...(o.features ?? []),
        ]
          .filter(Boolean)
          .join("\n"),
        sourceKey: `erp-item:${(o.sku || o.id).toLowerCase()}`,
        tags: ["erp-import"],
      }));

    const offeringMatches = findTopMatchingErpProducts(
      offeringCandidates,
      commandText,
      limit,
    );
    if (offeringMatches.length > 0) return offeringMatches;

    const activeDocs = docs.filter((d) => d.status === "active");
    return findTopMatchingErpProducts(activeDocs, commandText, limit);
  }

  async findBestMatchingProductDocument(
    workspaceId: string,
    commandText: string,
  ) {
    return (
      (await this.findTopMatchingProductDocuments(workspaceId, commandText, 1))[0] ??
      null
    );
  }

  /**
   * Builds factual grounding context from cached Business Profile & Tier-Isolated Knowledge Bases.
   * - Business Profile is cached (60s TTL) to eliminate redundant DB round-trips during multi-agent pipelines.
   * - Knowledge chunks are filtered by `agentId`, `department`, `trustTier`, and `expiresAt`.
   */
  async buildAgentGroundingContext(params: {
    workspaceId: string;
    query: string;
    knowledgeSourceIds: readonly string[];
    agentId?: string;
    department?: string;
    includeUnverifiedWeb?: boolean;
  }): Promise<{
    businessProfileText: string;
    knowledgeChunksText: string;
    text: string;
    hitCount: number;
    websiteUrl: string | null;
  }> {
    const hasAssignedKbs = params.knowledgeSourceIds.length > 0;
    const canSearchKnowledge =
      (hasAssignedKbs || Boolean(params.agentId)) &&
      params.query.trim().length >= 2;
    const [profile, hits] = await Promise.all([
      this.getBusinessProfile(params.workspaceId),
      canSearchKnowledge
        ? this.searchKnowledge(params.workspaceId, {
          query: params.query.slice(0, 400),
          knowledgeBaseIds: hasAssignedKbs
            ? [...params.knowledgeSourceIds]
            : undefined,
          agentId: params.agentId,
          department: params.department,
          includeUnverifiedWeb: params.includeUnverifiedWeb ?? true,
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
          "=== HỒ SƠ DOANH NGHIỆP & THƯƠNG HIỆU (NGUỒN SỰ THẬT CHÍNH THỨC) ===",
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
        .slice(0, 12);
      if (activeOfferings.length > 0) {
        profileSections.push(
          "=== KHO SẢN PHẨM / DỊCH VỤ & BẢNG GIÁ CHÍNH THỨC ===\n" +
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
                  ? ` | Thông số: ${o.features.join(", ")}`
                  : "";
              return `- [${o.type}]${o.sku ? ` [SKU: ${o.sku}]` : ""} ${o.name}: ${o.summary}${feats} | Giá: ${prices}`;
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
          "=== TRÍCH ĐOẠN KHO TRI THỨC LIÊN QUAN (ưu tiên nguồn 'official' hơn 'web_unverified') ===\n" +
          hits
            .map(
              (h, idx) =>
                `[${idx + 1}] (${h.knowledgeBaseName} — ${h.documentTitle} v${h.documentVersion} | tier=${h.trustTier}, scope=${h.scope}, tin cậy=${h.confidenceScore}%, score=${h.score}):\n${h.content}`,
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
      websiteUrl: profile.brand?.websiteUrl ?? null,
    };
  }

  async getCounts(workspaceId: string) {
    return this.repo.getKnowledgeCounts(workspaceId);
  }
}
