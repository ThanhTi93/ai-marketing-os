ALTER TABLE "knowledge_documents" ADD COLUMN "scope" text DEFAULT 'global' NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "target_department" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "target_agent_id" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "trust_tier" text DEFAULT 'official' NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "confidence_score" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "source_key" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "content_hash" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "created_by_agent_id" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "useful_retrieval_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "last_retrieved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "knowledge_documents_workspace_scope_status_idx" ON "knowledge_documents" USING btree ("workspace_id","scope","status");--> statement-breakpoint
CREATE INDEX "knowledge_documents_workspace_source_key_idx" ON "knowledge_documents" USING btree ("workspace_id","source_key");--> statement-breakpoint
CREATE INDEX "knowledge_documents_workspace_trust_expires_idx" ON "knowledge_documents" USING btree ("workspace_id","trust_tier","expires_at");