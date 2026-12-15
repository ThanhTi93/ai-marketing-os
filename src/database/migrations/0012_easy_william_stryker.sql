DROP INDEX "ai_providers_workspace_provider_uidx";--> statement-breakpoint
CREATE INDEX "ai_providers_workspace_provider_idx" ON "ai_providers" USING btree ("workspace_id","provider");