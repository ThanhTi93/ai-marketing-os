import {
  boolean,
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

export interface AgentModelParams {
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
}

export interface AgentMemoryConfig {
  enabled: boolean;
  maxHistoryMessages: number;
}

export interface AgentEvaluationCriterion {
  key: string;
  label: string;
  weight: number;
}

export const aiProviders = pgTable(
  "ai_providers",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // 'openai' | 'gemini' | 'anthropic' | 'mock'
    displayName: text("display_name").notNull(),
    encryptedApiKey: text("encrypted_api_key"),
    keyHint: text("key_hint"), // e.g. 'sk-...abcd' (never plaintext secret)
    baseUrl: text("base_url"),
    defaultModel: text("default_model").notNull(),
    status: text("status").notNull().default("active"), // 'active' | 'disabled' | 'error'
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("ai_providers_workspace_provider_idx").on(
      table.workspaceId,
      table.provider,
    ),
  ],
);

export const aiAgents = pgTable(
  "ai_agents",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull().default(""),
    department: text("department").notNull().default("General"),
    role: text("role").notNull().default("Marketing Specialist"),
    objective: text("objective").notNull().default(""),
    responsibilities: text("responsibilities").array().notNull().default([]),
    activePromptVersion: integer("active_prompt_version").notNull().default(1),
    modelProvider: text("model_provider").notNull().default("mock"),
    modelName: text("model_name").notNull().default("mock-marketing-v1"),
    modelParams: jsonb("model_params")
      .$type<AgentModelParams>()
      .notNull()
      .default({ temperature: 0.4, maxOutputTokens: 2048 }),
    inputSchemaKey: text("input_schema_key")
      .notNull()
      .default("general_marketing_v1"),
    outputSchemaKey: text("output_schema_key")
      .notNull()
      .default("general_marketing_v1"),
    knowledgeSourceIds: text("knowledge_source_ids")
      .array()
      .notNull()
      .default([]),
    allowedTools: text("allowed_tools").array().notNull().default([]),
    permissions: text("permissions").array().notNull().default([]),
    memoryConfig: jsonb("memory_config")
      .$type<AgentMemoryConfig>()
      .notNull()
      .default({ enabled: false, maxHistoryMessages: 0 }),
    evaluationCriteria: jsonb("evaluation_criteria")
      .$type<AgentEvaluationCriterion[]>()
      .notNull()
      .default([]),
    maxExecutionTimeMs: integer("max_execution_time_ms")
      .notNull()
      .default(30_000),
    maxTokenBudget: integer("max_token_budget").notNull().default(8_000),
    maxCostBudgetUsd: doublePrecision("max_cost_budget_usd")
      .notNull()
      .default(0.25),
    status: text("status").notNull().default("active"), // 'active' | 'paused' | 'archived'
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("ai_agents_workspace_slug_uidx").on(
      table.workspaceId,
      table.slug,
    ),
    index("ai_agents_workspace_status_idx").on(table.workspaceId, table.status),
  ],
);

export const agentPrompts = pgTable(
  "agent_prompts",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => aiAgents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    systemPrompt: text("system_prompt").notNull(),
    changelog: text("changelog").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_prompts_agent_version_uidx").on(
      table.agentId,
      table.version,
    ),
    index("agent_prompts_workspace_agent_idx").on(
      table.workspaceId,
      table.agentId,
    ),
  ],
);

export const agentExecutions = pgTable(
  "agent_executions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => aiAgents.id, { onDelete: "cascade" }),
    promptVersion: integer("prompt_version").notNull(),
    triggeredByType: text("triggered_by_type").notNull(), // 'user' | 'service' | 'system'
    triggeredById: text("triggered_by_id").notNull(),
    correlationId: text("correlation_id"),
    provider: text("provider").notNull(),
    modelName: text("model_name").notNull(),
    status: text("status").notNull().default("running"), // 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout'
    inputPayload: jsonb("input_payload")
      .$type<Record<string, unknown>>()
      .notNull(),
    contextSummary: text("context_summary"),
    outputPayload: jsonb("output_payload").$type<Record<string, unknown>>(),
    decisionSummary: text("decision_summary"),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    estimatedCostUsd: doublePrecision("estimated_cost_usd")
      .notNull()
      .default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("agent_executions_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    index("agent_executions_workspace_agent_idx").on(
      table.workspaceId,
      table.agentId,
    ),
  ],
);

export const agentExecutionSteps = pgTable(
  "agent_execution_steps",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    executionId: text("execution_id")
      .notNull()
      .references(() => agentExecutions.id, { onDelete: "cascade" }),
    stepOrder: integer("step_order").notNull(),
    stepType: text("step_type").notNull(),
    toolName: text("tool_name"),
    status: text("status").notNull(), // 'ok' | 'denied' | 'error'
    summary: text("summary").notNull(),
    inputPreview: jsonb("input_preview").$type<Record<string, unknown>>(),
    outputPreview: jsonb("output_preview").$type<Record<string, unknown>>(),
    durationMs: integer("duration_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("agent_execution_steps_exec_order_idx").on(
      table.executionId,
      table.stepOrder,
    ),
  ],
);

export const agentEvaluations = pgTable(
  "agent_evaluations",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    executionId: text("execution_id")
      .notNull()
      .references(() => agentExecutions.id, { onDelete: "cascade" }),
    evaluatorType: text("evaluator_type").notNull(), // 'human' | 'agent'
    evaluatorId: text("evaluator_id").notNull(),
    score: integer("score").notNull(),
    verdict: text("verdict").notNull(), // 'PASS' | 'REVISE' | 'BLOCKED'
    feedback: text("feedback").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("agent_evaluations_workspace_exec_idx").on(
      table.workspaceId,
      table.executionId,
    ),
  ],
);

export const agentCommandRuns = pgTable(
  "agent_command_runs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    command: text("command").notNull(),
    targetChannel: text("target_channel").notNull().default("auto"),
    offeringId: text("offering_id"),
    maxSpecialists: integer("max_specialists").notNull().default(3),
    status: text("status").notNull().default("running"), // 'running' | 'paused_sleeping' | 'completed' | 'failed'
    currentStepIndex: integer("current_step_index").notNull().default(0), // 0 = director, 1+ = plan[index - 1]
    pausedAgentSlug: text("paused_agent_slug"),
    pausedAgentName: text("paused_agent_name"),
    pausedReason: text("paused_reason"),
    checkpointState: jsonb("checkpoint_state")
      .$type<Record<string, unknown>>()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("agent_command_runs_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    index("agent_command_runs_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
  ],
);
