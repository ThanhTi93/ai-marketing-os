import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { workspaces } from "./workspaces";

export interface BrandGuidelinesData {
  tone: string;
  vocabularyDo: string[];
  vocabularyDont: string[];
  writingRules: string[];
  complianceNotes: string;
}

export interface OfferingPricingTier {
  name: string;
  priceVnd: number | null;
  billingCycle: string;
  notes: string;
}

export const brands = pgTable(
  "brands",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tagline: text("tagline").notNull().default(""),
    industry: text("industry").notNull().default(""),
    websiteUrl: text("website_url"),
    description: text("description").notNull().default(""),
    usp: text("usp").notNull().default(""),
    brandVoice: text("brand_voice").notNull().default(""),
    brandGuidelines: jsonb("brand_guidelines")
      .$type<BrandGuidelinesData>()
      .notNull()
      .default({
        tone: "Chuyên nghiệp, thực tế, dễ hiểu",
        vocabularyDo: [],
        vocabularyDont: [],
        writingRules: [],
        complianceNotes: "",
      }),
    salesPolicy: text("sales_policy").notNull().default(""),
    customerCarePolicy: text("customer_care_policy").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("brands_workspace_uidx").on(table.workspaceId)],
);

export const offerings = pgTable(
  "offerings",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    brandId: text("brand_id").references(() => brands.id, {
      onDelete: "set null",
    }),
    type: text("type").notNull().default("service"), // 'product' | 'service'
    name: text("name").notNull(),
    sku: text("sku").notNull().default(""),
    summary: text("summary").notNull().default(""),
    features: text("features").array().notNull().default([]),
    pricingTiers: jsonb("pricing_tiers")
      .$type<OfferingPricingTier[]>()
      .notNull()
      .default([]),
    targetAudience: text("target_audience").notNull().default(""),
    status: text("status").notNull().default("active"), // 'active' | 'draft' | 'archived'
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("offerings_workspace_status_idx").on(table.workspaceId, table.status),
  ],
);

export const customerPersonas = pgTable(
  "customer_personas",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    segment: text("segment").notNull().default(""),
    demographics: text("demographics").notNull().default(""),
    painPoints: text("pain_points").array().notNull().default([]),
    goals: text("goals").array().notNull().default([]),
    objections: text("objections").array().notNull().default([]),
    preferredChannels: text("preferred_channels").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("customer_personas_workspace_idx").on(table.workspaceId)],
);

export const competitors = pgTable(
  "competitors",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    websiteUrl: text("website_url"),
    positioning: text("positioning").notNull().default(""),
    strengths: text("strengths").array().notNull().default([]),
    weaknesses: text("weaknesses").array().notNull().default([]),
    pricingNotes: text("pricing_notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("competitors_workspace_idx").on(table.workspaceId)],
);

export const knowledgeBases = pgTable(
  "knowledge_bases",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    category: text("category").notNull().default("company"),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"), // 'active' | 'archived'
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("knowledge_bases_workspace_slug_uidx").on(
      table.workspaceId,
      table.slug,
    ),
  ],
);

export type KnowledgeScope = "global" | "department" | "agent";
export type KnowledgeTrustTier = "official" | "curated" | "web_unverified";

export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    knowledgeBaseId: text("knowledge_base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sourceType: text("source_type").notNull().default("manual"), // 'manual' | 'faq' | 'policy' | 'published_content' | 'campaign_history' | 'website_import' | 'web_learning' | 'agent_learning'
    content: text("content").notNull(),
    version: integer("version").notNull().default(1),
    tags: text("tags").array().notNull().default([]),
    status: text("status").notNull().default("active"), // 'active' | 'archived'
    // Tiered Memory Isolation (Global vs Department vs Agent-specific)
    scope: text("scope").$type<KnowledgeScope>().notNull().default("global"),
    targetDepartment: text("target_department"),
    targetAgentId: text("target_agent_id"),
    // Knowledge Hygiene, Trust Tier, Deduplication & Decay (TTL)
    trustTier: text("trust_tier")
      .$type<KnowledgeTrustTier>()
      .notNull()
      .default("official"),
    confidenceScore: integer("confidence_score").notNull().default(90),
    sourceKey: text("source_key"),
    contentHash: text("content_hash"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdByAgentId: text("created_by_agent_id"),
    usefulRetrievalCount: integer("useful_retrieval_count").notNull().default(0),
    lastRetrievedAt: timestamp("last_retrieved_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("knowledge_documents_workspace_kb_idx").on(
      table.workspaceId,
      table.knowledgeBaseId,
    ),
    index("knowledge_documents_workspace_scope_status_idx").on(
      table.workspaceId,
      table.scope,
      table.status,
    ),
    index("knowledge_documents_workspace_source_key_idx").on(
      table.workspaceId,
      table.sourceKey,
    ),
    index("knowledge_documents_workspace_trust_expires_idx").on(
      table.workspaceId,
      table.trustTier,
      table.expiresAt,
    ),
  ],
);

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    knowledgeBaseId: text("knowledge_base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: text("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenEstimate: integer("token_estimate").notNull().default(0),
    embedding: jsonb("embedding").$type<number[] | null>().default(null),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("knowledge_chunks_workspace_kb_idx").on(
      table.workspaceId,
      table.knowledgeBaseId,
    ),
    index("knowledge_chunks_document_idx").on(table.documentId),
  ],
);
