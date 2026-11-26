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
import { users } from "./auth";
import { workspaces } from "./workspaces";

export interface WorkflowStepLog {
  step: string;
  status: "started" | "completed" | "failed" | "skipped";
  message: string;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  metadata?: Record<string, unknown>;
}

export const workflowDefinitions = pgTable(
  "workflow_definitions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    workflowType: text("workflow_type").notNull().default("custom"),
    scheduleCron: text("schedule_cron").notNull().default(""),
    timezone: text("timezone").notNull().default("Asia/Ho_Chi_Minh"),
    n8nWorkflowId: text("n8n_workflow_id"),
    n8nWebhookUrl: text("n8n_webhook_url"),
    encryptedWebhookSecret: text("encrypted_webhook_secret"),
    webhookSecretHint: text("webhook_secret_hint"),
    isEnabled: boolean("is_enabled").notNull().default(true),
    maxRetries: integer("max_retries").notNull().default(3),
    templateFile: text("template_file"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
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
    uniqueIndex("workflow_definitions_ws_slug_uidx").on(
      table.workspaceId,
      table.slug,
    ),
  ],
);

export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    workflowDefinitionId: text("workflow_definition_id").references(
      () => workflowDefinitions.id,
      { onDelete: "set null" },
    ),
    workflowSlug: text("workflow_slug").notNull(),
    triggerSource: text("trigger_source").notNull().default("n8n_webhook"),
    externalExecutionId: text("external_execution_id"),
    idempotencyKey: text("idempotency_key"),
    status: text("status").notNull().default("running"),
    currentStep: text("current_step").notNull().default("init"),
    stepLogs: jsonb("step_logs")
      .$type<WorkflowStepLog[]>()
      .notNull()
      .default([]),
    summary: jsonb("summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    errorMessage: text("error_message"),
    correlationId: text("correlation_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("workflow_runs_ws_status_idx").on(
      table.workspaceId,
      table.status,
      table.startedAt,
    ),
    uniqueIndex("workflow_runs_ws_idempotency_uidx").on(
      table.workspaceId,
      table.idempotencyKey,
    ),
  ],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    deliveryId: text("delivery_id").notNull(),
    eventType: text("event_type").notNull(),
    source: text("source").notNull().default("n8n"),
    signatureVerified: boolean("signature_verified").notNull().default(false),
    payloadHash: text("payload_hash").notNull(),
    status: text("status").notNull().default("processed"),
    workflowRunId: text("workflow_run_id").references(() => workflowRuns.id, {
      onDelete: "set null",
    }),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("webhook_deliveries_ws_delivery_uidx").on(
      table.workspaceId,
      table.deliveryId,
    ),
    index("webhook_deliveries_ws_received_idx").on(
      table.workspaceId,
      table.receivedAt,
    ),
  ],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    method: text("method").notNull(),
    routePath: text("route_path").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code").notNull(),
    responseBody: jsonb("response_body")
      .$type<Record<string, unknown>>()
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("idempotency_keys_scope_uidx").on(
      table.workspaceId,
      table.idempotencyKey,
      table.method,
      table.routePath,
    ),
    index("idempotency_keys_expires_idx").on(table.expiresAt),
  ],
);
