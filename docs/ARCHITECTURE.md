# System Architecture — AI Marketing OS

## 1. Architectural Style
**Modular Monolith** built in a single Next.js App Router (TypeScript Strict) repository backed by PostgreSQL (Drizzle ORM) and orchestrated by external **n8n** workflows.

```mermaid
flowchart LR
  User["Admin / Editor / Reviewer"] -->|"HTTPS + Session Cookie"| NextUI["Next.js App Router UI & RSC"]
  N8N["n8n Automation Engine"] -->|"Bearer Service Token + Idempotency Key"| NextAPI["Next.js /api/v1 REST API"]
  NextUI --> ServiceLayer["Domain Modules (Service + Repository)"]
  NextAPI --> ServiceLayer
  ServiceLayer --> Security["RBAC, Workspace Guard, Audit, Rate Limit"]
  ServiceLayer --> AgentEngine["Shared AI Agent Engine (Phase 2+)"]
  AgentEngine --> Providers["Model Adapters (OpenAI / Gemini / Claude / Mock)"]
  ServiceLayer --> DB[("PostgreSQL + Drizzle ORM (+ pgvector later)")]
  ServiceLayer --> Platforms["Platform Adapters (FB / TikTok / CMS / Google - Phase 6+)"]
```

## 2. Responsibility Split

### Next.js Application (System of Record)
- Authentication (Better Auth database sessions), RBAC, and Workspace multi-tenancy.
- Service-to-service API authentication & webhook signature/replay verification.
- Shared AI Agent Engine (provider abstraction, prompt versioning, Zod structured outputs, tool permission gateway, execution/cost logging).
- Domain modules: Knowledge Base, Research, Ideas, Content Studio, SEO, Quality Gate, Approvals, Calendar, Publishing, CRM, Analytics.
- Admin Dashboard UI (Server Components for data fetching, Client Components for interactive workflows).

### n8n (External Orchestrator)
- Cron schedules (`Asia/Ho_Chi_Minh`), step sequencing, retry backoff for transient failures, approval wait states, and periodic report triggers.
- Calls versioned Next.js `/api/v1/*` endpoints using scoped Service Account tokens.
- Never connects directly to PostgreSQL.

## 3. Layered Module Architecture
Each domain in `src/modules/<domain>/` follows a strict unidirectional dependency flow:

1. **Delivery Layer** (`src/app/api/**`, `src/app/(dashboard)/**`, Server Actions):
   - Parse & validate input via Zod.
   - Extract and verify actor (`Session` or `ServiceAccount`) and `workspaceId`.
   - Enforce RBAC permission (`requirePermission`).
   - Map domain errors (`AppError`) to standardized HTTP responses with `correlationId`.
2. **Service Layer** (`src/modules/<domain>/service.ts`):
   - Implements business rules, transaction orchestration, and audit logging.
   - Calls repositories and core engines (`src/core/*`).
3. **Repository Layer** (`src/modules/<domain>/repository.ts`):
   - Encapsulates Drizzle ORM queries.
   - **Rule**: Every tenant query takes `workspaceId` as an explicit required parameter.
4. **Core Infrastructure** (`src/core/*`, `src/lib/*`, `src/database/*`):
   - `src/core/errors/`: Typed error hierarchy & HTTP error serializer.
   - `src/core/security/`: RBAC permission definitions, password/token hashing, AES-256-GCM encryption, SSRF URL guard, rate limiter, audit logger.
   - `src/lib/env.ts`: Zod-validated environment configuration (fails fast on missing required vars).
   - `src/lib/logger.ts`: Structured JSON logger with automatic secret redaction.

## 4. Directory Blueprint (Pragmatic Growth)
Only directories needed for the current phase are created; future module directories are added as their phase begins (no empty scaffolding bloat):

- **Phase 1 Active Structure**:
  - `src/app/(auth)/` — Login & Registration flows
  - `src/app/(dashboard)/` — Authenticated SaaS shell, Overview, Settings, Workspaces, planned module routes with honest phase roadmap states where appropriate (no fake buttons!)
  - `src/app/api/auth/[...all]/` — Better Auth handler
  - `src/app/api/health/` — Liveness & DB readiness check
  - `src/app/api/v1/` — Versioned API (workspaces, members, service-accounts, audit-logs)
  - `src/components/ui/`, `src/components/layouts/`, `src/components/shared/`
  - `src/modules/auth/`, `src/modules/workspaces/`, `src/modules/users/`
  - `src/core/errors/`, `src/core/security/`
  - `src/database/schema/`, `src/database/migrations/`, `src/database/seeds/`
  - `src/config/`, `src/lib/`, `src/types/`

## 5. Anti-Over-Engineering Guardrails
- No Redis/BullMQ/Kafka in MVP; PostgreSQL tables + n8n handle workflow states and retries.
- No separate microservices; modular boundaries inside TypeScript keep refactoring low-cost.
- `pgvector` extension will be enabled only in Phase 3 when semantic chunk retrieval is implemented (PostgreSQL image already uses `pgvector/pgvector:pg16` in Docker Compose so no DB migration pain later).
- TanStack Query is deferred until client-side polling/optimistic tables require it (Server Components + Server Actions handle Phase 1 cleanly).
