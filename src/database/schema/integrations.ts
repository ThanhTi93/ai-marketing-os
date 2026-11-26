import { sql } from "drizzle-orm";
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
import { contentCalendar, contentItems } from "./marketing";
import { workspaces } from "./workspaces";

export const platformIntegrations = pgTable(
  "platform_integrations",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(), // 'facebook' | 'tiktok' | 'website_cms' | 'ga4' | 'gsc'
    displayName: text("display_name").notNull(),
    accountIdentifier: text("account_identifier").notNull(), // Page ID, Site URL, Property ID...
    endpointUrl: text("endpoint_url"), // HTTPS endpoint for Website CMS / Custom API
    mode: text("mode").notNull().default("mock_sandbox"), // 'mock_sandbox' | 'live'
    encryptedCredentials: text("encrypted_credentials"), // AES-256-GCM JSON
    credentialHint: text("credential_hint"),
    scopes: text("scopes").array().notNull().default([]),
    status: text("status").notNull().default("active"), // 'active' | 'paused' | 'disconnected'
    healthStatus: text("health_status").notNull().default("mock_sandbox"), // 'healthy' | 'degraded' | 'expired' | 'disconnected' | 'mock_sandbox'
    lastHealthCheckAt: timestamp("last_health_check_at", {
      withTimezone: true,
    }),
    lastHealthError: text("last_health_error"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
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
    uniqueIndex("platform_integrations_ws_platform_acc_uidx").on(
      table.workspaceId,
      table.platform,
      table.accountIdentifier,
    ),
    index("platform_integrations_ws_status_idx").on(
      table.workspaceId,
      table.status,
    ),
  ],
);

export const publishingJobs = pgTable(
  "publishing_jobs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    approvedVersion: integer("approved_version").notNull(),
    calendarEntryId: text("calendar_entry_id").references(
      () => contentCalendar.id,
      { onDelete: "set null" },
    ),
    integrationId: text("integration_id").references(
      () => platformIntegrations.id,
      { onDelete: "set null" },
    ),
    platform: text("platform").notNull(), // 'facebook' | 'tiktok' | 'website_cms'
    executionMode: text("execution_mode").notNull().default("mock_sandbox"), // 'mock_sandbox' | 'live'
    idempotencyKey: text("idempotency_key").notNull(),
    mediaUrl: text("media_url"),
    status: text("status").notNull().default("queued"), // 'queued' | 'publishing' | 'published' | 'failed' | 'cancelled'
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    externalPostId: text("external_post_id"),
    externalPostUrl: text("external_post_url"),
    lastError: text("last_error"),
    responseSummary: jsonb("response_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("publishing_jobs_ws_idempotency_uidx").on(
      table.workspaceId,
      table.idempotencyKey,
    ),
    uniqueIndex("publishing_jobs_active_unique_idx")
      .on(
        table.workspaceId,
        table.contentItemId,
        table.approvedVersion,
        table.integrationId,
      )
      .where(sql`${table.status} IN ('publishing', 'published') AND ${table.integrationId} IS NOT NULL`),
    index("publishing_jobs_ws_status_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
  ],
);

export const publishingJobAttempts = pgTable(
  "publishing_job_attempts",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    jobId: text("job_id")
      .notNull()
      .references(() => publishingJobs.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").notNull(),
    status: text("status").notNull(), // 'succeeded' | 'failed'
    httpStatus: integer("http_status"),
    externalPostId: text("external_post_id"),
    errorMessage: text("error_message"),
    durationMs: integer("duration_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("publishing_job_attempts_job_idx").on(
      table.workspaceId,
      table.jobId,
      table.attemptNumber,
    ),
  ],
);
