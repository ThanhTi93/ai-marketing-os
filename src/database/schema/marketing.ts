import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { agentExecutions } from "./agents";
import { users } from "./auth";
import { workspaces } from "./workspaces";

export interface ResearchInsightItem {
  finding: string;
  evidence: string;
  brandRelevanceScore: number;
}

export interface ResearchSourceItem {
  title: string;
  reference: string;
  verified: boolean;
}

export interface ContentVisualBrief {
  agentSlug: "visual-designer" | "thumbnail-designer";
  agentName: string;
  decisionSummary: string;
  summary: string;
  keyPoints: string[];
  recommendedActions: Array<{
    priority: "high" | "medium" | "low";
    action: string;
    expectedOutcome: string;
  }>;
  executionId?: string;
  imageUrl?: string;
  imageSource?: "ai_imagen" | "brand_compositor";
  imagePrompt?: string;
  imageNote?: string;
}

export interface ContentCmsUpdateTarget {
  integrationId: string;
  collection: string;
  action?: "create" | "update";
  targetId?: string | number;
  slug?: string;
  siteName?: string;
  proposedData?: Record<string, unknown>;
}

export interface ContentSeoMeta {
  primaryKeyword?: string;
  metaTitle?: string;
  metaDescription?: string;
  slug?: string;
  category?: string;
  visualBrief?: ContentVisualBrief;
  cmsUpdateTarget?: ContentCmsUpdateTarget;
}

export interface QualityCriteriaScores {
  targetAudienceFit: number; // max 20
  practicalValue: number; // max 20
  engagementHook: number; // max 15
  seoPlatformOpt: number; // max 15
  conversionPotential: number; // max 15
  factualAccuracy: number; // max 10
  brandConsistency: number; // max 5
}

export interface ReviewIssueItem {
  severity: "critical" | "high" | "medium" | "low";
  category: string;
  description: string;
  evidence: string;
  suggestion: string;
}

export const marketResearch = pgTable(
  "market_research",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    topic: text("topic").notNull(),
    marketSegment: text("market_segment").notNull().default(""),
    summary: text("summary").notNull().default(""),
    insights: jsonb("insights")
      .$type<ResearchInsightItem[]>()
      .notNull()
      .default([]),
    unmetNeeds: text("unmet_needs").array().notNull().default([]),
    sources: jsonb("sources")
      .$type<ResearchSourceItem[]>()
      .notNull()
      .default([]),
    limitations: text("limitations").array().notNull().default([]),
    executionId: text("execution_id").references(() => agentExecutions.id, {
      onDelete: "set null",
    }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("market_research_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const marketingTrends = pgTable(
  "marketing_trends",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    topic: text("topic").notNull(),
    sourceName: text("source_name").notNull().default("Workspace Research"),
    sourceUrl: text("source_url"),
    brandRelevanceScore: integer("brand_relevance_score").notNull().default(70),
    summary: text("summary").notNull().default(""),
    verified: boolean("verified").notNull().default(false),
    status: text("status").notNull().default("new"), // 'new' | 'shortlisted' | 'used' | 'dismissed'
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("marketing_trends_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
  ],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    objective: text("objective").notNull().default(""),
    targetAudience: text("target_audience").notNull().default(""),
    channels: text("channels").array().notNull().default([]),
    status: text("status").notNull().default("planning"), // 'planning' | 'active' | 'paused' | 'completed'
    startDate: timestamp("start_date", { withTimezone: true }),
    endDate: timestamp("end_date", { withTimezone: true }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("campaigns_workspace_slug_uidx").on(
      table.workspaceId,
      table.slug,
    ),
    index("campaigns_workspace_status_idx").on(table.workspaceId, table.status),
  ],
);

export const contentIdeas = pgTable(
  "content_ideas",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    channel: text("channel").notNull().default("facebook"),
    targetPersona: text("target_persona").notNull().default(""),
    hook: text("hook").notNull().default(""),
    cta: text("cta").notNull().default(""),
    score: integer("score").notNull().default(75),
    rationale: text("rationale").notNull().default(""),
    isDuplicate: boolean("is_duplicate").notNull().default(false),
    status: text("status").notNull().default("new"), // 'new' | 'selected' | 'in_production' | 'rejected'
    executionId: text("execution_id").references(() => agentExecutions.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("content_ideas_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    index("content_ideas_workspace_norm_idx").on(
      table.workspaceId,
      table.normalizedTitle,
    ),
  ],
);

export const contentItems = pgTable(
  "content_items",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    ideaId: text("idea_id").references(() => contentIdeas.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    channel: text("channel").notNull().default("facebook"), // 'facebook' | 'tiktok' | 'website' | 'landing_page'
    status: text("status").notNull().default("draft"),
    currentVersion: integer("current_version").notNull().default(1),
    approvedVersion: integer("approved_version"),
    revisionCount: integer("revision_count").notNull().default(0),
    maxRevisions: integer("max_revisions").notNull().default(5),
    latestScore: integer("latest_score"),
    latestVerdict: text("latest_verdict"), // 'PASS' | 'REVISE' | 'BLOCKED'
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("content_items_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    index("content_items_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const contentVersions = pgTable(
  "content_versions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    hook: text("hook").notNull().default(""),
    body: text("body").notNull(),
    cta: text("cta").notNull().default(""),
    hashtags: text("hashtags").array().notNull().default([]),
    seoMeta: jsonb("seo_meta").$type<ContentSeoMeta>().notNull().default({}),
    changeSummary: text("change_summary").notNull().default(""),
    createdByType: text("created_by_type").notNull().default("user"), // 'user' | 'agent' | 'service'
    createdById: text("created_by_id").notNull(),
    executionId: text("execution_id").references(() => agentExecutions.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("content_versions_item_version_uidx").on(
      table.contentItemId,
      table.version,
    ),
    index("content_versions_workspace_item_idx").on(
      table.workspaceId,
      table.contentItemId,
    ),
  ],
);

export const contentReviews = pgTable(
  "content_reviews",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    contentVersion: integer("content_version").notNull(),
    reviewRound: integer("review_round").notNull().default(1),
    reviewerType: text("reviewer_type").notNull(), // 'quality_gate' | 'critic_agent' | 'qa_agent' | 'human'
    reviewerId: text("reviewer_id").notNull(),
    totalScore: integer("total_score").notNull(),
    criteriaScores: jsonb("criteria_scores")
      .$type<QualityCriteriaScores>()
      .notNull(),
    strengths: text("strengths").array().notNull().default([]),
    issues: jsonb("issues").$type<ReviewIssueItem[]>().notNull().default([]),
    hasCriticalViolation: boolean("has_critical_violation")
      .notNull()
      .default(false),
    finalDecision: text("final_decision").notNull(), // 'PASS' | 'REVISE' | 'BLOCKED'
    executionId: text("execution_id").references(() => agentExecutions.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("content_reviews_workspace_item_idx").on(
      table.workspaceId,
      table.contentItemId,
    ),
  ],
);

export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    resourceType: text("resource_type").notNull().default("content_item"),
    resourceId: text("resource_id").notNull(),
    contentVersion: integer("content_version").notNull(),
    status: text("status").notNull().default("pending"), // 'pending' | 'approved' | 'rejected'
    requestedByType: text("requested_by_type").notNull().default("user"),
    requestedById: text("requested_by_id").notNull(),
    decidedByUserId: text("decided_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    decisionNote: text("decision_note").notNull().default(""),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("approval_requests_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    index("approval_requests_resource_idx").on(
      table.workspaceId,
      table.resourceId,
    ),
  ],
);

export const contentCalendar = pgTable(
  "content_calendar",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    approvedVersion: integer("approved_version").notNull(),
    channel: text("channel").notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    timezone: text("timezone").notNull().default("Asia/Ho_Chi_Minh"),
    status: text("status").notNull().default("scheduled"), // 'scheduled' | 'cancelled' | 'published'
    notes: text("notes").notNull().default(""),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("content_calendar_workspace_sched_idx").on(
      table.workspaceId,
      table.scheduledFor,
    ),
  ],
);

export const seoKeywords = pgTable(
  "seo_keywords",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    searchIntent: text("search_intent").notNull().default("commercial"),
    topicCluster: text("topic_cluster").notNull().default(""),
    priority: text("priority").notNull().default("medium"), // 'high' | 'medium' | 'low'
    targetUrl: text("target_url"),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("research"), // 'research' | 'planned' | 'published'
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("seo_keywords_workspace_keyword_uidx").on(
      table.workspaceId,
      table.keyword,
    ),
  ],
);

export const seoContentBriefs = pgTable(
  "seo_content_briefs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    keywordId: text("keyword_id").references(() => seoKeywords.id, {
      onDelete: "set null",
    }),
    primaryKeyword: text("primary_keyword").notNull(),
    searchIntent: text("search_intent").notNull().default("commercial"),
    secondaryKeywords: text("secondary_keywords").array().notNull().default([]),
    topicCluster: text("topic_cluster").notNull().default(""),
    metaTitle: text("meta_title").notNull(),
    metaDescription: text("meta_description").notNull(),
    slug: text("slug").notNull(),
    headingStructure: text("heading_structure").array().notNull().default([]),
    internalLinkSuggestions: text("internal_link_suggestions")
      .array()
      .notNull()
      .default([]),
    technicalRecommendations: text("technical_recommendations")
      .array()
      .notNull()
      .default([]),
    executionId: text("execution_id").references(() => agentExecutions.id, {
      onDelete: "set null",
    }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("seo_content_briefs_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  ],
);
