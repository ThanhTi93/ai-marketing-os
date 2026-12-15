CREATE TABLE "conversion_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"channel" text NOT NULL,
	"event_type" text NOT NULL,
	"value_vnd" bigint DEFAULT 0 NOT NULL,
	"reference_type" text,
	"reference_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_metrics" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"metric_date" text NOT NULL,
	"channel" text NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"engagements" integer DEFAULT 0 NOT NULL,
	"leads_count" integer DEFAULT 0 NOT NULL,
	"conversions_count" integer DEFAULT 0 NOT NULL,
	"revenue_vnd" bigint DEFAULT 0 NOT NULL,
	"ad_spend_vnd" bigint DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"notes" text,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "growth_experiments" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"title" text NOT NULL,
	"channel" text DEFAULT 'multi_channel' NOT NULL,
	"hypothesis" text NOT NULL,
	"metric_to_track" text NOT NULL,
	"next_action" text NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"baseline_value" double precision,
	"result_value" double precision,
	"outcome_summary" text,
	"report_id" text,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketing_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"period" text DEFAULT 'daily' NOT NULL,
	"title" text NOT NULL,
	"agent_slug" text DEFAULT 'data-analyst' NOT NULL,
	"execution_id" text,
	"decision_summary" text NOT NULL,
	"key_findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"root_causes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"next_cycle_priorities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metrics_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversion_events" ADD CONSTRAINT "conversion_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_metrics" ADD CONSTRAINT "daily_metrics_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_metrics" ADD CONSTRAINT "daily_metrics_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "growth_experiments" ADD CONSTRAINT "growth_experiments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "growth_experiments" ADD CONSTRAINT "growth_experiments_report_id_marketing_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."marketing_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "growth_experiments" ADD CONSTRAINT "growth_experiments_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_reports" ADD CONSTRAINT "marketing_reports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_reports" ADD CONSTRAINT "marketing_reports_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversion_events_ws_occurred_idx" ON "conversion_events" USING btree ("workspace_id","occurred_at");--> statement-breakpoint
CREATE INDEX "conversion_events_ws_channel_idx" ON "conversion_events" USING btree ("workspace_id","channel","event_type");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_metrics_ws_date_channel_uidx" ON "daily_metrics" USING btree ("workspace_id","metric_date","channel");--> statement-breakpoint
CREATE INDEX "daily_metrics_ws_date_idx" ON "daily_metrics" USING btree ("workspace_id","metric_date");--> statement-breakpoint
CREATE INDEX "growth_experiments_ws_status_idx" ON "growth_experiments" USING btree ("workspace_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "marketing_reports_ws_period_created_idx" ON "marketing_reports" USING btree ("workspace_id","period","created_at");