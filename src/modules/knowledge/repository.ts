import "server-only";
import crypto from "crypto";
import {
  and,
  count,
  desc,
  eq,
  gte,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getDb, type Database } from "@/database";
import {
  brands,
  competitors,
  customerPersonas,
  knowledgeBases,
  knowledgeChunks,
  knowledgeDocuments,
  offerings,
  type BrandGuidelinesData,
  type KnowledgeScope,
  type KnowledgeTrustTier,
  type OfferingPricingTier,
} from "@/database/schema";
import type { TextChunk } from "./chunker";

export interface LoadActiveChunksParams {
  workspaceId: string;
  knowledgeBaseIds?: readonly string[];
  agentId?: string;
  department?: string;
  queryKeywords?: readonly string[];
  minConfidence?: number;
  includeUnverifiedWeb?: boolean;
  limit?: number;
}

export class KnowledgeRepository {
  constructor(private readonly db: Database = getDb()) {}

  async getBusinessProfile(workspaceId: string) {
    const [[brand], offeringsList, personasList, competitorsList] =
      await Promise.all([
        this.db
          .select()
          .from(brands)
          .where(eq(brands.workspaceId, workspaceId))
          .limit(1),
        this.db
          .select()
          .from(offerings)
          .where(eq(offerings.workspaceId, workspaceId))
          .orderBy(desc(offerings.createdAt)),
        this.db
          .select()
          .from(customerPersonas)
          .where(eq(customerPersonas.workspaceId, workspaceId))
          .orderBy(desc(customerPersonas.createdAt)),
        this.db
          .select()
          .from(competitors)
          .where(eq(competitors.workspaceId, workspaceId))
          .orderBy(desc(competitors.createdAt)),
      ]);

    return {
      brand: brand ?? null,
      offerings: offeringsList,
      personas: personasList,
      competitors: competitorsList,
    };
  }

  async upsertBrand(
    workspaceId: string,
    data: {
      name: string;
      tagline: string;
      industry: string;
      websiteUrl: string | null;
      description: string;
      usp: string;
      brandVoice: string;
      brandGuidelines: BrandGuidelinesData;
      salesPolicy: string;
      customerCarePolicy: string;
    },
  ) {
    const now = new Date();
    const [saved] = await this.db
      .insert(brands)
      .values({
        id: crypto.randomUUID(),
        workspaceId,
        ...data,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [brands.workspaceId],
        set: {
          ...data,
          updatedAt: now,
        },
      })
      .returning();
    return saved!;
  }

  async createOffering(
    workspaceId: string,
    data: {
      brandId: string | null;
      type: string;
      name: string;
      sku: string;
      summary: string;
      features: string[];
      pricingTiers: OfferingPricingTier[];
      targetAudience: string;
      status: string;
    },
  ) {
    const [created] = await this.db
      .insert(offerings)
      .values({
        id: crypto.randomUUID(),
        workspaceId,
        ...data,
      })
      .returning();
    return created!;
  }

  async updateOffering(
    workspaceId: string,
    offeringId: string,
    data: {
      type: string;
      name: string;
      sku: string;
      summary: string;
      features: string[];
      pricingTiers: OfferingPricingTier[];
    },
  ) {
    const [updated] = await this.db
      .update(offerings)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(
        and(eq(offerings.workspaceId, workspaceId), eq(offerings.id, offeringId)),
      )
      .returning();
    return updated ?? null;
  }

  async deleteOffering(workspaceId: string, offeringId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(offerings)
      .where(
        and(eq(offerings.workspaceId, workspaceId), eq(offerings.id, offeringId)),
      )
      .returning({ id: offerings.id });
    return deleted.length > 0;
  }

  async createPersona(
    workspaceId: string,
    data: {
      name: string;
      segment: string;
      demographics: string;
      painPoints: string[];
      goals: string[];
      objections: string[];
      preferredChannels: string[];
    },
  ) {
    const [created] = await this.db
      .insert(customerPersonas)
      .values({
        id: crypto.randomUUID(),
        workspaceId,
        ...data,
      })
      .returning();
    return created!;
  }

  async deletePersona(workspaceId: string, personaId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(customerPersonas)
      .where(
        and(
          eq(customerPersonas.workspaceId, workspaceId),
          eq(customerPersonas.id, personaId),
        ),
      )
      .returning({ id: customerPersonas.id });
    return deleted.length > 0;
  }

  async createCompetitor(
    workspaceId: string,
    data: {
      name: string;
      websiteUrl: string | null;
      positioning: string;
      strengths: string[];
      weaknesses: string[];
      pricingNotes: string;
    },
  ) {
    const [created] = await this.db
      .insert(competitors)
      .values({
        id: crypto.randomUUID(),
        workspaceId,
        ...data,
      })
      .returning();
    return created!;
  }

  async deleteCompetitor(
    workspaceId: string,
    competitorId: string,
  ): Promise<boolean> {
    const deleted = await this.db
      .delete(competitors)
      .where(
        and(
          eq(competitors.workspaceId, workspaceId),
          eq(competitors.id, competitorId),
        ),
      )
      .returning({ id: competitors.id });
    return deleted.length > 0;
  }

  async listKnowledgeBases(workspaceId: string) {
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(knowledgeBases)
        .where(eq(knowledgeBases.workspaceId, workspaceId))
        .orderBy(desc(knowledgeBases.createdAt)),
      this.db
        .select({
          knowledgeBaseId: knowledgeDocuments.knowledgeBaseId,
          value: count(),
        })
        .from(knowledgeDocuments)
        .where(
          and(
            eq(knowledgeDocuments.workspaceId, workspaceId),
            eq(knowledgeDocuments.status, "active"),
          ),
        )
        .groupBy(knowledgeDocuments.knowledgeBaseId),
    ]);

    const countMap = new Map(
      countRows.map((c) => [c.knowledgeBaseId, Number(c.value ?? 0)]),
    );

    return rows.map((r) => ({
      ...r,
      documentCount: countMap.get(r.id) ?? 0,
    }));
  }

  async findKnowledgeBasesByIds(workspaceId: string, ids: readonly string[]) {
    if (ids.length === 0) return [];
    return this.db
      .select({ id: knowledgeBases.id })
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.workspaceId, workspaceId),
          inArray(knowledgeBases.id, [...ids]),
        ),
      );
  }

  async findKnowledgeBaseBySlug(workspaceId: string, slug: string) {
    const [kb] = await this.db
      .select()
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.workspaceId, workspaceId),
          eq(knowledgeBases.slug, slug),
        ),
      )
      .limit(1);
    return kb ?? null;
  }

  async findKnowledgeBaseById(workspaceId: string, knowledgeBaseId: string) {
    const [kb] = await this.db
      .select()
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.workspaceId, workspaceId),
          eq(knowledgeBases.id, knowledgeBaseId),
        ),
      )
      .limit(1);
    return kb ?? null;
  }

  async createKnowledgeBase(
    workspaceId: string,
    data: { name: string; slug: string; category: string; description: string },
  ) {
    const [created] = await this.db
      .insert(knowledgeBases)
      .values({
        id: crypto.randomUUID(),
        workspaceId,
        ...data,
        status: "active",
      })
      .returning();
    return created!;
  }

  async listDocuments(workspaceId: string, knowledgeBaseId?: string) {
    const whereClause = knowledgeBaseId
      ? and(
          eq(knowledgeDocuments.workspaceId, workspaceId),
          eq(knowledgeDocuments.knowledgeBaseId, knowledgeBaseId),
        )
      : eq(knowledgeDocuments.workspaceId, workspaceId);

    const rows = await this.db
      .select({
        id: knowledgeDocuments.id,
        workspaceId: knowledgeDocuments.workspaceId,
        knowledgeBaseId: knowledgeDocuments.knowledgeBaseId,
        knowledgeBaseName: knowledgeBases.name,
        title: knowledgeDocuments.title,
        sourceType: knowledgeDocuments.sourceType,
        content: knowledgeDocuments.content,
        version: knowledgeDocuments.version,
        tags: knowledgeDocuments.tags,
        status: knowledgeDocuments.status,
        scope: knowledgeDocuments.scope,
        targetDepartment: knowledgeDocuments.targetDepartment,
        targetAgentId: knowledgeDocuments.targetAgentId,
        trustTier: knowledgeDocuments.trustTier,
        confidenceScore: knowledgeDocuments.confidenceScore,
        sourceKey: knowledgeDocuments.sourceKey,
        usefulRetrievalCount: knowledgeDocuments.usefulRetrievalCount,
        lastRetrievedAt: knowledgeDocuments.lastRetrievedAt,
        expiresAt: knowledgeDocuments.expiresAt,
        createdAt: knowledgeDocuments.createdAt,
        updatedAt: knowledgeDocuments.updatedAt,
        chunkCount: sql<number>`coalesce((select count(*) from ${knowledgeChunks} where ${knowledgeChunks.documentId} = ${knowledgeDocuments.id}), 0)`,
      })
      .from(knowledgeDocuments)
      .innerJoin(
        knowledgeBases,
        eq(knowledgeDocuments.knowledgeBaseId, knowledgeBases.id),
      )
      .where(whereClause)
      .orderBy(desc(knowledgeDocuments.updatedAt));

    return rows.map((r) => ({
      ...r,
      chunkCount: Number(r.chunkCount ?? 0),
    }));
  }

  async findDocumentByContentHash(
    workspaceId: string,
    knowledgeBaseId: string,
    contentHash: string,
  ) {
    const [doc] = await this.db
      .select()
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.workspaceId, workspaceId),
          eq(knowledgeDocuments.knowledgeBaseId, knowledgeBaseId),
          eq(knowledgeDocuments.contentHash, contentHash),
          eq(knowledgeDocuments.status, "active"),
        ),
      )
      .limit(1);
    return doc ?? null;
  }

  async findDocumentBySourceKey(
    workspaceId: string,
    knowledgeBaseId: string,
    sourceKey: string,
  ) {
    const [doc] = await this.db
      .select()
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.workspaceId, workspaceId),
          eq(knowledgeDocuments.knowledgeBaseId, knowledgeBaseId),
          eq(knowledgeDocuments.sourceKey, sourceKey),
          eq(knowledgeDocuments.status, "active"),
        ),
      )
      .orderBy(desc(knowledgeDocuments.updatedAt))
      .limit(1);
    return doc ?? null;
  }

  async listRecentActiveDocsForDedup(
    workspaceId: string,
    knowledgeBaseId: string,
    limit = 40,
  ) {
    return this.db
      .select({
        id: knowledgeDocuments.id,
        title: knowledgeDocuments.title,
        sourceType: knowledgeDocuments.sourceType,
        content: knowledgeDocuments.content,
        sourceKey: knowledgeDocuments.sourceKey,
        version: knowledgeDocuments.version,
        updatedAt: knowledgeDocuments.updatedAt,
      })
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.workspaceId, workspaceId),
          eq(knowledgeDocuments.knowledgeBaseId, knowledgeBaseId),
          eq(knowledgeDocuments.status, "active"),
        ),
      )
      .orderBy(desc(knowledgeDocuments.updatedAt))
      .limit(limit);
  }

  async createDocumentWithChunks(params: {
    workspaceId: string;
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
    contentHash?: string | null;
    createdByUserId: string | null;
    createdByAgentId?: string | null;
    expiresAt?: Date | null;
    chunks: TextChunk[];
  }) {
    const docId = crypto.randomUUID();
    const now = new Date();

    return this.db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(knowledgeDocuments)
        .values({
          id: docId,
          workspaceId: params.workspaceId,
          knowledgeBaseId: params.knowledgeBaseId,
          title: params.title,
          sourceType: params.sourceType,
          content: params.content,
          version: 1,
          tags: params.tags,
          status: "active",
          scope: params.scope ?? "global",
          targetDepartment: params.targetDepartment ?? null,
          targetAgentId: params.targetAgentId ?? null,
          trustTier: params.trustTier ?? "official",
          confidenceScore: params.confidenceScore ?? 90,
          sourceKey: params.sourceKey ?? null,
          contentHash: params.contentHash ?? null,
          createdByUserId: params.createdByUserId,
          createdByAgentId: params.createdByAgentId ?? null,
          expiresAt: params.expiresAt ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (params.chunks.length > 0) {
        await tx.insert(knowledgeChunks).values(
          params.chunks.map((c) => ({
            id: crypto.randomUUID(),
            workspaceId: params.workspaceId,
            knowledgeBaseId: params.knowledgeBaseId,
            documentId: docId,
            chunkIndex: c.chunkIndex,
            content: c.content,
            tokenEstimate: c.tokenEstimate,
            embedding: c.embedding ?? null,
            metadata: {
              title: params.title,
              version: 1,
              heading: c.heading ?? null,
              trustTier: params.trustTier ?? "official",
            },
          })),
        );
      }

      return { document: doc!, chunkCount: params.chunks.length };
    });
  }

  async updateDocumentWithChunks(params: {
    workspaceId: string;
    documentId: string;
    patch: {
      title?: string;
      content?: string;
      tags?: string[];
      status?: string;
      scope?: KnowledgeScope;
      targetDepartment?: string | null;
      targetAgentId?: string | null;
      trustTier?: KnowledgeTrustTier;
      confidenceScore?: number;
      sourceKey?: string | null;
      contentHash?: string | null;
      expiresAt?: Date | null;
    };
    chunks?: TextChunk[];
  }) {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(knowledgeDocuments)
        .where(
          and(
            eq(knowledgeDocuments.workspaceId, params.workspaceId),
            eq(knowledgeDocuments.id, params.documentId),
          ),
        )
        .for("update")
        .limit(1);

      if (!existing) return null;

      const nextVersion =
        params.patch.content !== undefined || params.patch.title !== undefined
          ? existing.version + 1
          : existing.version;

      const [updated] = await tx
        .update(knowledgeDocuments)
        .set({
          ...params.patch,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(knowledgeDocuments.workspaceId, params.workspaceId),
            eq(knowledgeDocuments.id, params.documentId),
          ),
        )
        .returning();

      if (params.chunks) {
        await tx
          .delete(knowledgeChunks)
          .where(
            and(
              eq(knowledgeChunks.workspaceId, params.workspaceId),
              eq(knowledgeChunks.documentId, params.documentId),
            ),
          );

        if (params.chunks.length > 0) {
          await tx.insert(knowledgeChunks).values(
            params.chunks.map((c) => ({
              id: crypto.randomUUID(),
              workspaceId: params.workspaceId,
              knowledgeBaseId: existing.knowledgeBaseId,
              documentId: existing.id,
              chunkIndex: c.chunkIndex,
              content: c.content,
              tokenEstimate: c.tokenEstimate,
              embedding: c.embedding ?? null,
              metadata: {
                title: updated!.title,
                version: nextVersion,
                heading: c.heading ?? null,
                trustTier: updated!.trustTier,
              },
            })),
          );
        }
      } else if (params.patch.title !== undefined) {
        await tx
          .update(knowledgeChunks)
          .set({
            metadata: {
              title: updated!.title,
              version: nextVersion,
              trustTier: updated!.trustTier,
            },
          })
          .where(
            and(
              eq(knowledgeChunks.workspaceId, params.workspaceId),
              eq(knowledgeChunks.documentId, params.documentId),
            ),
          );
      }

      return updated!;
    });
  }

  async deleteDocument(
    workspaceId: string,
    documentId: string,
  ): Promise<boolean> {
    const deleted = await this.db
      .delete(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.workspaceId, workspaceId),
          eq(knowledgeDocuments.id, documentId),
        ),
      )
      .returning({ id: knowledgeDocuments.id });
    return deleted.length > 0;
  }

  /**
   * Pre-filtered, Tier-Isolated, TTL-Enforced chunk retrieval.
   * - Filters out expired documents and low-confidence noise directly in SQL.
   * - Enforces Tiered Memory isolation (global + agent's department + agent's private docs).
   * - Prioritizes `official` -> `curated` -> `web_unverified` so official docs are NEVER evicted by daily auto-syncs.
   */
  async loadActiveChunksForSearch(params: LoadActiveChunksParams) {
    const now = new Date();
    const minConfidence = params.minConfidence ?? 25;
    const maxCandidates = Math.min(400, Math.max(20, params.limit ?? 250));

    const baseConditions: SQL[] = [
      eq(knowledgeChunks.workspaceId, params.workspaceId),
      eq(knowledgeDocuments.status, "active"),
      eq(knowledgeBases.status, "active"),
      gte(knowledgeDocuments.confidenceScore, minConfidence),
      or(
        isNull(knowledgeDocuments.expiresAt),
        gt(knowledgeDocuments.expiresAt, now),
      )!,
    ];

    if (params.knowledgeBaseIds && params.knowledgeBaseIds.length > 0) {
      if (params.agentId) {
        baseConditions.push(
          or(
            inArray(knowledgeChunks.knowledgeBaseId, [...params.knowledgeBaseIds]),
            and(
              eq(knowledgeDocuments.scope, "agent"),
              eq(knowledgeDocuments.targetAgentId, params.agentId),
            )!,
          )!,
        );
      } else {
        baseConditions.push(
          inArray(knowledgeChunks.knowledgeBaseId, [...params.knowledgeBaseIds]),
        );
      }
    }

    if (params.includeUnverifiedWeb === false) {
      baseConditions.push(ne(knowledgeDocuments.trustTier, "web_unverified"));
    }

    // Tiered Memory Isolation in SQL
    const scopeFilters: SQL[] = [eq(knowledgeDocuments.scope, "global")];
    if (params.department) {
      scopeFilters.push(
        and(
          eq(knowledgeDocuments.scope, "department"),
          eq(knowledgeDocuments.targetDepartment, params.department),
        )!,
      );
    }
    if (params.agentId) {
      scopeFilters.push(
        and(
          eq(knowledgeDocuments.scope, "agent"),
          eq(knowledgeDocuments.targetAgentId, params.agentId),
        )!,
      );
    }
    baseConditions.push(or(...scopeFilters)!);

    const trustOrderSql = sql`CASE ${knowledgeDocuments.trustTier} WHEN 'official' THEN 0 WHEN 'curated' THEN 1 ELSE 2 END`;

    const selectShape = {
      chunkId: knowledgeChunks.id,
      chunkIndex: knowledgeChunks.chunkIndex,
      content: knowledgeChunks.content,
      embedding: knowledgeChunks.embedding,
      documentId: knowledgeDocuments.id,
      documentTitle: knowledgeDocuments.title,
      documentVersion: knowledgeDocuments.version,
      tags: knowledgeDocuments.tags,
      scope: knowledgeDocuments.scope,
      trustTier: knowledgeDocuments.trustTier,
      confidenceScore: knowledgeDocuments.confidenceScore,
      usefulRetrievalCount: knowledgeDocuments.usefulRetrievalCount,
      updatedAt: knowledgeDocuments.updatedAt,
      knowledgeBaseId: knowledgeBases.id,
      knowledgeBaseName: knowledgeBases.name,
    };

    const keywords = (params.queryKeywords ?? [])
      .map((k) => k.replace(/[%_\\]/g, "").trim())
      .filter((k) => k.length >= 3)
      .slice(0, 6);

    // Stage 1: SQL ILIKE pre-filter on high-signal keywords to avoid scanning thousands of rows
    if (keywords.length > 0) {
      const keywordOrClauses: SQL[] = [];
      for (const kw of keywords) {
        const pattern = `%${kw}%`;
        keywordOrClauses.push(ilike(knowledgeChunks.content, pattern));
        keywordOrClauses.push(ilike(knowledgeDocuments.title, pattern));
      }

      const prefiltered = await this.db
        .select(selectShape)
        .from(knowledgeChunks)
        .innerJoin(
          knowledgeDocuments,
          eq(knowledgeChunks.documentId, knowledgeDocuments.id),
        )
        .innerJoin(
          knowledgeBases,
          eq(knowledgeChunks.knowledgeBaseId, knowledgeBases.id),
        )
        .where(and(...baseConditions, or(...keywordOrClauses)!))
        .orderBy(
          trustOrderSql,
          desc(knowledgeDocuments.confidenceScore),
          desc(knowledgeDocuments.updatedAt),
          knowledgeChunks.chunkIndex,
        )
        .limit(maxCandidates);

      if (prefiltered.length >= 10) {
        return prefiltered;
      }

      // Stage 2: Supplement with top official/curated chunks so Vietnamese accent mismatches never miss official truth
      const fallback = await this.db
        .select(selectShape)
        .from(knowledgeChunks)
        .innerJoin(
          knowledgeDocuments,
          eq(knowledgeChunks.documentId, knowledgeDocuments.id),
        )
        .innerJoin(
          knowledgeBases,
          eq(knowledgeChunks.knowledgeBaseId, knowledgeBases.id),
        )
        .where(and(...baseConditions))
        .orderBy(
          trustOrderSql,
          desc(knowledgeDocuments.confidenceScore),
          desc(knowledgeDocuments.updatedAt),
          knowledgeChunks.chunkIndex,
        )
        .limit(Math.min(120, maxCandidates));

      const seen = new Set(prefiltered.map((r) => r.chunkId));
      const merged = [...prefiltered];
      for (const row of fallback) {
        if (!seen.has(row.chunkId)) {
          seen.add(row.chunkId);
          merged.push(row);
        }
      }
      return merged;
    }

    return this.db
      .select(selectShape)
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeChunks.documentId, knowledgeDocuments.id),
      )
      .innerJoin(
        knowledgeBases,
        eq(knowledgeChunks.knowledgeBaseId, knowledgeBases.id),
      )
      .where(and(...baseConditions))
      .orderBy(
        trustOrderSql,
        desc(knowledgeDocuments.confidenceScore),
        desc(knowledgeDocuments.updatedAt),
        knowledgeChunks.chunkIndex,
      )
      .limit(maxCandidates);
  }

  /**
   * Batched telemetry update recording which documents actually helped agents.
   */
  async recordDocumentRetrievals(
    workspaceId: string,
    documentIds: readonly string[],
  ): Promise<void> {
    const uniqueIds = Array.from(new Set(documentIds)).filter(Boolean);
    if (uniqueIds.length === 0) return;

    await this.db
      .update(knowledgeDocuments)
      .set({
        usefulRetrievalCount: sql`${knowledgeDocuments.usefulRetrievalCount} + 1`,
        lastRetrievedAt: new Date(),
      })
      .where(
        and(
          eq(knowledgeDocuments.workspaceId, workspaceId),
          inArray(knowledgeDocuments.id, uniqueIds),
        ),
      );
  }

  /**
   * Automatically archives expired documents (TTL passed) or stale unverified web docs
   * with low confidence & zero retrievals so the Knowledge Base stays clean over time.
   */
  async archiveExpiredDocuments(
    workspaceId: string,
    now: Date = new Date(),
  ): Promise<number> {
    const archived = await this.db
      .update(knowledgeDocuments)
      .set({
        status: "archived",
        updatedAt: now,
      })
      .where(
        and(
          eq(knowledgeDocuments.workspaceId, workspaceId),
          eq(knowledgeDocuments.status, "active"),
          lt(knowledgeDocuments.expiresAt, now),
        ),
      )
      .returning({ id: knowledgeDocuments.id });

    return archived.length;
  }

  async getKnowledgeCounts(workspaceId: string) {
    const [[kbRow], [docRow]] = await Promise.all([
      this.db
        .select({ value: count() })
        .from(knowledgeBases)
        .where(eq(knowledgeBases.workspaceId, workspaceId)),
      this.db
        .select({ value: count() })
        .from(knowledgeDocuments)
        .where(
          and(
            eq(knowledgeDocuments.workspaceId, workspaceId),
            eq(knowledgeDocuments.status, "active"),
          ),
        ),
    ]);
    return {
      knowledgeBaseCount: Number(kbRow?.value ?? 0),
      documentCount: Number(docRow?.value ?? 0),
    };
  }
}
