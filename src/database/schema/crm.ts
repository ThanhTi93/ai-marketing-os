import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { campaigns } from "./marketing";
import { workspaces } from "./workspaces";

export const leads = pgTable(
  "leads",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    email: text("email"),
    emailNormalized: text("email_normalized"),
    phone: text("phone"),
    phoneNormalized: text("phone_normalized"),
    company: text("company"),
    source: text("source").notNull().default("manual"), // 'facebook' | 'tiktok' | 'website' | 'landing_page' | 'referral' | 'manual' | 'n8n_webhook'
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
    }),
    stage: text("stage").notNull().default("new"), // 'new' | 'contacted' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost'
    score: integer("score").notNull().default(0),
    qualificationTier: text("qualification_tier").notNull().default("COLD"), // 'HOT' | 'WARM' | 'COLD' | 'UNQUALIFIED'
    estimatedValueVnd: bigint("estimated_value_vnd", { mode: "number" })
      .notNull()
      .default(0),
    budgetRange: text("budget_range"),
    needSummary: text("need_summary"),
    timeline: text("timeline"),
    identifiedNeeds: jsonb("identified_needs")
      .$type<string[]>()
      .notNull()
      .default([]),
    tags: text("tags").array().notNull().default([]),
    requiresHumanHandoff: boolean("requires_human_handoff")
      .notNull()
      .default(false),
    handoffReason: text("handoff_reason"),
    handoffResolvedAt: timestamp("handoff_resolved_at", { withTimezone: true }),
    assignedToUserId: text("assigned_to_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    lostReason: text("lost_reason"),
    lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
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
    index("leads_ws_stage_updated_idx").on(
      table.workspaceId,
      table.stage,
      table.updatedAt,
    ),
    index("leads_ws_tier_score_idx").on(
      table.workspaceId,
      table.qualificationTier,
      table.score,
    ),
    index("leads_ws_email_norm_idx").on(table.workspaceId, table.emailNormalized),
    index("leads_ws_phone_norm_idx").on(table.workspaceId, table.phoneNormalized),
  ],
);

export const leadActivities = pgTable(
  "lead_activities",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    activityType: text("activity_type").notNull(), // 'note' | 'call' | 'email' | 'meeting' | 'ai_qualification' | 'ai_draft' | 'handoff' | 'stage_change'
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    actorType: text("actor_type").notNull().default("user"), // 'user' | 'agent' | 'system'
    actorId: text("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("lead_activities_ws_lead_created_idx").on(
      table.workspaceId,
      table.leadId,
      table.createdAt,
    ),
  ],
);

export const leadStatusHistory = pgTable(
  "lead_status_history",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    fromStage: text("from_stage"),
    toStage: text("to_stage").notNull(),
    reason: text("reason"),
    changedByUserId: text("changed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("lead_status_history_ws_lead_created_idx").on(
      table.workspaceId,
      table.leadId,
      table.createdAt,
    ),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    channel: text("channel").notNull().default("manual"), // 'facebook_messenger' | 'zalo' | 'website_chat' | 'email' | 'phone' | 'manual'
    subject: text("subject").notNull(),
    status: text("status").notNull().default("open"), // 'open' | 'waiting_human' | 'resolved'
    requiresHumanHandoff: boolean("requires_human_handoff")
      .notNull()
      .default(false),
    handoffReason: text("handoff_reason"),
    assignedToUserId: text("assigned_to_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("conversations_ws_lead_status_idx").on(
      table.workspaceId,
      table.leadId,
      table.status,
    ),
    index("conversations_ws_status_last_msg_idx").on(
      table.workspaceId,
      table.status,
      table.lastMessageAt,
    ),
  ],
);

export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderType: text("sender_type").notNull(), // 'customer' | 'agent_draft' | 'human_agent' | 'system'
    senderId: text("sender_id"),
    agentSlug: text("agent_slug"), // 'sales-assistant' | 'customer-care'
    body: text("body").notNull(),
    approvalStatus: text("approval_status").notNull().default("not_required"), // 'not_required' | 'pending_review' | 'approved_ready' | 'rejected' | 'logged_sent'
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    reviewedByUserId: text("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("conversation_messages_ws_conv_created_idx").on(
      table.workspaceId,
      table.conversationId,
      table.createdAt,
    ),
  ],
);
