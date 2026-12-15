import {
  bigint,
  doublePrecision,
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

export const dailyMetrics = pgTable(
  "daily_metrics",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    metricDate: text("metric_date").notNull(), // YYYY-MM-DD in workspace timezone
    channel: text("channel").notNull(), // 'facebook' | 'tiktok' | 'website' | 'email' | 'all'
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    engagements: integer("engagements").notNull().default(0),
    leadsCount: integer("leads_count").notNull().default(0),
    conversionsCount: integer("conversions_count").notNull().default(0),
    revenueVnd: bigint("revenue_vnd", { mode: "number" }).notNull().default(0),
    adSpendVnd: bigint("ad_spend_vnd", { mode: "number" }).notNull().default(0),
    source: text("source").notNull().default("manual"), // 'manual' | 'ga4' | 'gsc' | 'platform_sync'
    notes: text("notes"),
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
    uniqueIndex("daily_metrics_ws_date_channel_uidx").on(
      table.workspaceId,
      table.metricDate,
      table.channel,
    ),
    index("daily_metrics_ws_date_idx").on(table.workspaceId, table.metricDate),
  ],
);

export const conversionEvents = pgTable(
  "conversion_events",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(), // 'facebook' | 'tiktok' | 'website' | 'direct' | 'referral'
    eventType: text("event_type").notNull(), // 'lead_captured' | 'qualified' | 'deal_won' | 'form_submit' | 'booking'
    valueVnd: bigint("value_vnd", { mode: "number" }).notNull().default(0),
    referenceType: text("reference_type"), // 'lead' | 'content_item' | 'campaign'
    referenceId: text("reference_id"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("conversion_events_ws_occurred_idx").on(
      table.workspaceId,
      table.occurredAt,
    ),
    index("conversion_events_ws_channel_idx").on(
      table.workspaceId,
      table.channel,
      table.eventType,
    ),
  ],
);

export const marketingReports = pgTable(
  "marketing_reports",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    period: text("period").notNull().default("daily"), // 'daily' | 'weekly' | 'monthly'
    title: text("title").notNull(),
    agentSlug: text("agent_slug").notNull().default("data-analyst"), // 'data-analyst' | 'growth-optimizer' | 'deterministic'
    executionId: text("execution_id"),
    decisionSummary: text("decision_summary").notNull(),
    keyFindings: jsonb("key_findings").$type<string[]>().notNull().default([]),
    rootCauses: jsonb("root_causes").$type<string[]>().notNull().default([]),
    nextCyclePriorities: jsonb("next_cycle_priorities")
      .$type<string[]>()
      .notNull()
      .default([]),
    metricsSnapshot: jsonb("metrics_snapshot")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("marketing_reports_ws_period_created_idx").on(
      table.workspaceId,
      table.period,
      table.createdAt,
    ),
  ],
);

export const growthExperiments = pgTable(
  "growth_experiments",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    channel: text("channel").notNull().default("multi_channel"),
    hypothesis: text("hypothesis").notNull(),
    metricToTrack: text("metric_to_track").notNull(),
    nextAction: text("next_action").notNull(),
    status: text("status").notNull().default("proposed"), // 'proposed' | 'running' | 'won' | 'inconclusive' | 'stopped'
    baselineValue: doublePrecision("baseline_value"),
    resultValue: doublePrecision("result_value"),
    outcomeSummary: text("outcome_summary"),
    reportId: text("report_id").references(() => marketingReports.id, {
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
    index("growth_experiments_ws_status_idx").on(
      table.workspaceId,
      table.status,
      table.updatedAt,
    ),
  ],
);
