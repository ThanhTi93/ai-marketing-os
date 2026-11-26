import "server-only";
import crypto from "crypto";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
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
  type OfferingPricingTier,
} from "@/database/schema";
import type { TextChunk } from "./chunker";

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

  async createDocumentWithChunks(params: {
    workspaceId: string;
    knowledgeBaseId: string;
    title: string;
    sourceType: string;
    content: string;
    tags: string[];
    createdByUserId: string | null;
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
          createdByUserId: params.createdByUserId,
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
            metadata: { title: params.title, version: 1 },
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
              metadata: {
                title: updated!.title,
                version: nextVersion,
              },
            })),
          );
        }
      } else if (params.patch.title !== undefined) {
        // Keep chunk metadata synced on title-only updates
        await tx
          .update(knowledgeChunks)
          .set({
            metadata: {
              title: updated!.title,
              version: nextVersion,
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

  async loadActiveChunksForSearch(
    workspaceId: string,
    knowledgeBaseIds?: readonly string[],
  ) {
    const conditions = [
      eq(knowledgeChunks.workspaceId, workspaceId),
      eq(knowledgeDocuments.status, "active"),
      eq(knowledgeBases.status, "active"),
    ];
    if (knowledgeBaseIds && knowledgeBaseIds.length > 0) {
      conditions.push(inArray(knowledgeChunks.knowledgeBaseId, [...knowledgeBaseIds]));
    }

    return this.db
      .select({
        chunkId: knowledgeChunks.id,
        chunkIndex: knowledgeChunks.chunkIndex,
        content: knowledgeChunks.content,
        documentId: knowledgeDocuments.id,
        documentTitle: knowledgeDocuments.title,
        documentVersion: knowledgeDocuments.version,
        tags: knowledgeDocuments.tags,
        knowledgeBaseId: knowledgeBases.id,
        knowledgeBaseName: knowledgeBases.name,
      })
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeChunks.documentId, knowledgeDocuments.id),
      )
      .innerJoin(
        knowledgeBases,
        eq(knowledgeChunks.knowledgeBaseId, knowledgeBases.id),
      )
      .where(and(...conditions))
      .orderBy(desc(knowledgeDocuments.updatedAt), knowledgeChunks.chunkIndex)
      .limit(1000);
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
