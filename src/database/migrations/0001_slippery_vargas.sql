CREATE TABLE "agent_evaluations" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"execution_id" text NOT NULL,
	"evaluator_type" text NOT NULL,
	"evaluator_id" text NOT NULL,
	"score" integer NOT NULL,
	"verdict" text NOT NULL,
	"feedback" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_execution_steps" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"execution_id" text NOT NULL,
	"step_order" integer NOT NULL,
	"step_type" text NOT NULL,
	"tool_name" text,
	"status" text NOT NULL,
	"summary" text NOT NULL,
	"input_preview" jsonb,
	"output_preview" jsonb,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_executions" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"prompt_version" integer NOT NULL,
	"triggered_by_type" text NOT NULL,
	"triggered_by_id" text NOT NULL,
	"correlation_id" text,
	"provider" text NOT NULL,
	"model_name" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"input_payload" jsonb NOT NULL,
	"context_summary" text,
	"output_payload" jsonb,
	"decision_summary" text,
	"prompt_tokens" integer DEFAULT 0 NOT NULL,
	"completion_tokens" integer DEFAULT 0 NOT NULL,
	"total_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"error_code" text,
	"error_message" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_prompts" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"version" integer NOT NULL,
	"system_prompt" text NOT NULL,
	"changelog" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_agents" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"department" text DEFAULT 'General' NOT NULL,
	"role" text DEFAULT 'Marketing Specialist' NOT NULL,
	"objective" text DEFAULT '' NOT NULL,
	"responsibilities" text[] DEFAULT '{}' NOT NULL,
	"active_prompt_version" integer DEFAULT 1 NOT NULL,
	"model_provider" text DEFAULT 'mock' NOT NULL,
	"model_name" text DEFAULT 'mock-marketing-v1' NOT NULL,
	"model_params" jsonb DEFAULT '{"temperature":0.4,"maxOutputTokens":2048}'::jsonb NOT NULL,
	"input_schema_key" text DEFAULT 'general_marketing_v1' NOT NULL,
	"output_schema_key" text DEFAULT 'general_marketing_v1' NOT NULL,
	"knowledge_source_ids" text[] DEFAULT '{}' NOT NULL,
	"allowed_tools" text[] DEFAULT '{}' NOT NULL,
	"permissions" text[] DEFAULT '{}' NOT NULL,
	"memory_config" jsonb DEFAULT '{"enabled":false,"maxHistoryMessages":0}'::jsonb NOT NULL,
	"evaluation_criteria" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"max_execution_time_ms" integer DEFAULT 30000 NOT NULL,
	"max_token_budget" integer DEFAULT 8000 NOT NULL,
	"max_cost_budget_usd" double precision DEFAULT 0.25 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_providers" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"provider" text NOT NULL,
	"display_name" text NOT NULL,
	"encrypted_api_key" text,
	"key_hint" text,
	"base_url" text,
	"default_model" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_evaluations" ADD CONSTRAINT "agent_evaluations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_evaluations" ADD CONSTRAINT "agent_evaluations_execution_id_agent_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."agent_executions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_execution_steps" ADD CONSTRAINT "agent_execution_steps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_execution_steps" ADD CONSTRAINT "agent_execution_steps_execution_id_agent_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."agent_executions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_executions" ADD CONSTRAINT "agent_executions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_executions" ADD CONSTRAINT "agent_executions_agent_id_ai_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."ai_agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_prompts" ADD CONSTRAINT "agent_prompts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_prompts" ADD CONSTRAINT "agent_prompts_agent_id_ai_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."ai_agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_prompts" ADD CONSTRAINT "agent_prompts_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_agents" ADD CONSTRAINT "ai_agents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_providers" ADD CONSTRAINT "ai_providers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_evaluations_workspace_exec_idx" ON "agent_evaluations" USING btree ("workspace_id","execution_id");--> statement-breakpoint
CREATE INDEX "agent_execution_steps_exec_order_idx" ON "agent_execution_steps" USING btree ("execution_id","step_order");--> statement-breakpoint
CREATE INDEX "agent_executions_workspace_created_idx" ON "agent_executions" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_executions_workspace_agent_idx" ON "agent_executions" USING btree ("workspace_id","agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_prompts_agent_version_uidx" ON "agent_prompts" USING btree ("agent_id","version");--> statement-breakpoint
CREATE INDEX "agent_prompts_workspace_agent_idx" ON "agent_prompts" USING btree ("workspace_id","agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_agents_workspace_slug_uidx" ON "ai_agents" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE INDEX "ai_agents_workspace_status_idx" ON "ai_agents" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_providers_workspace_provider_uidx" ON "ai_providers" USING btree ("workspace_id","provider");