CREATE TABLE "agent_command_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"created_by_user_id" text,
	"command" text NOT NULL,
	"target_channel" text DEFAULT 'auto' NOT NULL,
	"offering_id" text,
	"max_specialists" integer DEFAULT 3 NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"current_step_index" integer DEFAULT 0 NOT NULL,
	"paused_agent_slug" text,
	"paused_agent_name" text,
	"paused_reason" text,
	"checkpoint_state" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_command_runs" ADD CONSTRAINT "agent_command_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_command_runs" ADD CONSTRAINT "agent_command_runs_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_command_runs_workspace_created_idx" ON "agent_command_runs" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_command_runs_workspace_status_idx" ON "agent_command_runs" USING btree ("workspace_id","status");