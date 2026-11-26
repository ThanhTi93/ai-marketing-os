# Database Design — AI Marketing OS

## 1. Design Principles
- **Engine**: PostgreSQL 16 (`pgvector/pgvector:pg16` container ready for Phase 3 semantic search).
- **ORM & Migrations**: Drizzle ORM (`drizzle-orm/node-postgres`) + `drizzle-kit` SQL migrations stored in `src/database/migrations/`.
- **Tenant Isolation**: Every business table includes a non-null `workspace_id` FK referencing `workspaces(id)` with composite indexes starting with `workspace_id`.
- **Identifiers**: `text` / UUID strings (`crypto.randomUUID()` for application entities; Better Auth string IDs for identity tables) so IDs are opaque and non-enumerable.
- **Timestamps**: `timestamp(..., { withTimezone: true })` (`created_at`, `updated_at`) consistently across tables.
- **Secret Protection**: No plaintext third-party API keys or OAuth tokens. Service account tokens store only `token_prefix` + `token_hash` (SHA-256). OAuth/API secrets (Phase 2/6) use AES-256-GCM encrypted columns.

## 2. Pragmatic Normalization (Avoiding Over-Engineering)
The master prompt lists ~60 conceptual tables. To avoid premature bloat while supporting every business requirement, we consolidate minor lookup tables where enums or scoped JSONB metadata are cleaner, and roll out schemas **incrementally per phase**:

### Phase 1 — Foundation Schema (Implemented Now)
| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `users` | Human user identities (Better Auth compatible) | `PK(id)`, `UNIQUE(email)` |
| `sessions` | Database-backed auth sessions + active workspace pointer | `PK(id)`, `UNIQUE(token)`, `FK(user_id -> users.id)`, `IDX(user_id)` |
| `accounts` | Credential password hashes & future OAuth sign-in accounts | `PK(id)`, `FK(user_id -> users.id)`, `IDX(user_id)` |
| `verifications` | Email/token verification records (Better Auth) | `PK(id)`, `IDX(identifier)` |
| `workspaces` | Tenant containers with timezone (`Asia/Ho_Chi_Minh`), locale (`vi`), plan | `PK(id)`, `UNIQUE(slug)` |
| `roles` | System & workspace-scoped RBAC role definitions with `permissions` array | `PK(id)`, `UNIQUE NULLS NOT DISTINCT (workspace_id, slug)` (null `workspace_id` = system role) |
| `workspace_members` | User-to-Workspace membership & role assignment | `PK(id)`, `UNIQUE(workspace_id, user_id)`, `FK(workspace_id)`, `FK(user_id)`, `FK(role_id)` |
| `service_accounts` | Machine credentials for n8n & automation clients | `PK(id)`, `UNIQUE(token_hash)`, `FK(workspace_id)`, `IDX(workspace_id, status)` |
| `audit_logs` | Immutable security & business action trail | `PK(id)`, `FK(workspace_id)`, `IDX(workspace_id, created_at)`, `IDX(correlation_id)` |

> **Simplification Decision**: Instead of separate `permissions` + `role_permissions` join tables in Phase 1, canonical permission strings (`workspace:read`, `agents:execute`, etc.) are strictly typed in `src/core/security/permissions.ts` and persisted as `text[]` on `roles`. This preserves full DB-driven custom role flexibility without extra 3-way joins on every request.

### Phase 2 — AI Agent Engine Schema (Planned)
- `ai_providers` (workspace-scoped encrypted provider credentials + health status)
- `ai_agents` (18+ configurable agents: slug, department, role, objective, model config, schemas, budgets, status)
- `agent_prompts` (immutable prompt versions per agent, active version pointer)
- `agent_tool_permissions` (explicit allowlist mapping agent -> registered tool keys + constraints)
- `agent_executions` (run state, input/output JSONB, token counts, estimated USD cost, latency, error code, correlation_id)
- `agent_execution_steps` (tool calls and decision summaries — never hidden chain-of-thought)
- `agent_evaluations` (automated & human scores + feedback)

### Phase 3 — Business Profile & Knowledge Base Schema (Planned)
- `brands`, `products_services` (unified offering catalog with `type: product | service`, pricing JSONB), `customer_personas`, `competitors`
- `knowledge_bases`, `knowledge_documents` (versioned docs), `knowledge_chunks` (with `vector(1536)` embedding column once pgvector is active), `agent_knowledge_sources`

### Phase 4 — Marketing, Content & SEO Schema (Planned)
- `market_research` (with structured `sources` JSONB), `marketing_trends`, `content_ideas`
- `campaigns`, `content_items`, `content_versions`, `content_reviews` (100-pt rubric scores, issues, severity, `PASS`/`REVISE`/`BLOCKED`), `content_assets`, `content_calendar`
- `seo_keywords`, `seo_topic_clusters`, `seo_content_briefs`, `seo_reports`
- `approval_requests` (polymorphic human gate for content/publishing/actions)

### Phase 5 — Automation & n8n Tracking Schema (Planned)
- `workflow_definitions`, `workflow_runs`, `workflow_steps`, `webhook_events` (stores `delivery_id` / `idempotency_key` for replay protection)

### Phase 6 — Publishing & Platform Integrations Schema (Planned)
- `platform_integrations` (encrypted OAuth tokens, status `DISCONNECTED`/`CONNECTED`/`EXPIRED`/`ERROR`, expires_at), `social_accounts`, `publishing_jobs` (unique idempotency key preventing duplicate posts), `publishing_attempts`, `published_posts`

### Phase 7 — Lead Generation & CRM Schema (Planned)
- `leads`, `lead_activities`, `lead_status_history`, `conversations`, `conversation_messages`

### Phase 8 — Analytics & Growth Schema (Planned)
- `daily_metrics`, `content_metrics`, `conversion_events`, `marketing_reports`, `growth_experiments`

## 3. Migration & Seed Strategy
- Generate SQL migrations via `npm run db:generate`; apply via `npm run db:migrate`.
- Destructive migrations (`DROP TABLE`, `DROP COLUMN`) require explicit user approval.
- Development seed (`npm run db:seed`) is **idempotent** (`onConflictDoNothing` / upsert) and creates:
  - 5 system RBAC roles (`owner`, `admin`, `editor`, `reviewer`, `viewer`).
  - Default demo workspace (`AI Marketing Demo`, timezone `Asia/Ho_Chi_Minh`) and an admin dev account (credentials documented in `.env.example` / `README.md`, clearly flagged as development-only).
