# Architecture Decision Records (ADRs)

## ADR-001: Modular Monolith in Next.js App Router + External n8n
- **Status**: Accepted
- **Context**: System requires rich admin UI, relational data integrity, RBAC, AI agent execution, and scheduled multi-step marketing workflows without operational bloat.
- **Decision**: Build a single Next.js App Router TypeScript Modular Monolith (`src/modules/*`, `src/core/*`, `src/database/*`) backed by PostgreSQL + Drizzle ORM, while delegating scheduling, retries, and approval wait states to external n8n calling `/api/v1/*`.
- **Consequences**: Zero microservices/Redis/BullMQ overhead in MVP; clear module boundaries allow future extraction if scale demands it.

## ADR-002: Better Auth with Drizzle Adapter over NextAuth v5 Beta
- **Status**: Accepted
- **Context**: Master Prompt specifies "Auth.js hoặc giải pháp tương thích đã được kiểm chứng" with credentials login, session management, RBAC, and service-to-service auth. `next-auth` v5 remains in beta and treats credentials + DB sessions as secondary patterns.
- **Decision**: Adopt **Better Auth** (`better-auth`) using its official Drizzle PostgreSQL adapter and `nextCookies()` plugin for human authentication (email/password + database sessions + secure HttpOnly cookies), paired with a dedicated `service_accounts` table for SHA-256 hashed n8n bearer tokens.
- **Consequences**: Production-stable auth, instant DB session revocation, native TypeScript types, and clean separation between human sessions and machine service accounts.

## ADR-003: Incremental Phase-by-Phase Database Schema & Pragmatic RBAC
- **Status**: Accepted
- **Context**: Master Prompt lists ~60 target tables while explicitly warning against over-engineering and restricting Session 1 to Phases 0–1.
- **Decision**: Implement the Phase 1 foundation schema (`users`, `sessions`, `accounts`, `verifications`, `workspaces`, `roles`, `workspace_members`, `service_accounts`, `audit_logs`) now, storing typed permission strings in `roles.permissions` (`text[]`) instead of adding redundant `permissions` + `role_permissions` join tables. Future domain schemas are added cleanly via incremental Drizzle migrations per phase.
- **Consequences**: Clean migrations, zero unused tables in Phase 1, full DB-backed role customization, and fast permission checks.

## ADR-004: Next.js 15.5.x LTS Compatibility on Local Node 20.19.0
- **Status**: Accepted
- **Context**: Local runtime is Node `v20.19.0` with `npm 10.8.2`. Both Next.js 15.5.x and Next.js 16 run on Node 20.19.0, while Next.js 15.5.x offers mature ecosystem compatibility with Tailwind CSS, Better Auth, Vitest, and standard `middleware.ts`.
- **Decision**: Pin stable **Next.js 15.5.x** + **React 19** + **Tailwind CSS v4** (or v3.4/v4 cleanly configured with shadcn tokens) + **Drizzle ORM** + **Zod v3/v4** (using Zod v3.24+ for universal compatibility across Better Auth, React Hook Form `@hookform/resolvers`, and Vercel AI SDK).
- **Consequences**: Predictable builds, zero peer-dependency friction with Vercel AI SDK and `@hookform/resolvers` in Phases 2–4.

## ADR-005: pgvector-Ready PostgreSQL Container from Day 1
- **Status**: Accepted
- **Context**: Phase 3 requires semantic search via `pgvector`. Switching PostgreSQL images later can complicate local volumes.
- **Decision**: Use `pgvector/pgvector:pg16` in `docker-compose.yml` from Phase 1, enabling the `vector` extension only when Phase 3 Knowledge Base migrations require it.
- **Consequences**: Zero-friction upgrade path to semantic embeddings in Phase 3.

## ADR-006: Honest Phase Roadmap UI Instead of Fake Placeholder Controls
- **Status**: Accepted
- **Context**: The sidebar lists all 20 navigation items across Phases 1–8, while Section 10 & 16 strictly forbid decorative/fake buttons or demo data posing as live data.
- **Decision**: Render all 20 sidebar items in the navigation shell with clear Phase badges for upcoming modules (`Phase 2`–`Phase 8`). Phase 1 pages (`Overview`, `Settings`, `Workspaces/Team`, `Execution/Audit Logs`) are backed by real PostgreSQL data; upcoming module routes render an honest, informative module readiness screen showing scope, dependencies, and target phase — with zero fake action buttons.
- **Consequences**: Complete SaaS navigation architecture from Day 1 with 100% honesty and zero deceptive UI.

## ADR-007: Phase 0 Critique Refinements (Null-Safe Uniqueness, Active Workspace Cookie, Lazy Env Validation)
- **Status**: Accepted
- **Context**: Phase 0 architectural critique identified three edge cases before implementation: (1) PostgreSQL `UNIQUE(workspace_id, slug)` permits duplicate NULL `workspace_id` rows unless `NULLS NOT DISTINCT` is set; (2) storing active workspace selection in a server-validated HttpOnly cookie keeps Better Auth's `sessions` table clean while enabling SSR workspace switching; (3) eager top-level env throwing breaks Docker multi-stage `next build` without runtime secrets.
- **Decision**: (1) Use PostgreSQL 16 `UNIQUE NULLS NOT DISTINCT` on `roles(workspace_id, slug)`; (2) use an HttpOnly `amos_workspace_id` cookie always verified against `workspace_members` on the server (while `/api/v1/workspaces/[workspaceId]/*` uses explicit path params); (3) validate env strictly via Zod inside `getEnv()` with fail-fast runtime checks and safe build-time behavior.
- **Consequences**: Prevents duplicate system roles, guarantees zero-trust tenant switching, and enables clean reproducible Docker builds.
