# Development Roadmap & Acceptance Criteria

## Phase 0 — Discovery & Planning
- **P0-T1**: Inspect repository & local environment (`Node`, `npm`, `Docker`, `Git`).
  - *AC*: Environment documented, empty repo initialized with Git.
- **P0-T2**: Author complete technical documentation (`docs/PRD.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `SECURITY.md`, `AGENTS.md`, `WORKFLOWS.md`, `TESTING.md`, `ROADMAP.md`, `DECISIONS.md`, `PROGRESS.md`).
  - *AC*: All 11 docs written, aligned with Master Prompt, anti-over-engineering decisions recorded.
- **P0-T3**: Create `AGENTS.md` and `.agents/rules/project-rules.md`.
  - *AC*: Mandatory coding, security, and phase-continuity rules codified in Antigravity-compatible format.
- **P0-T4**: Self-critique Phase 0 design and resolve architectural gaps before writing code.
  - *AC*: All identified design flaws recorded in `DECISIONS.md` and fixed in docs.

## Phase 1 — Project Foundation (Current Session Scope)
- **P1-T1**: Scaffold Next.js App Router (TypeScript Strict), Tailwind CSS, shadcn/ui base primitives, Lucide Icons, ESLint, Prettier, Vitest, Docker Compose (`postgres:pgvector`, `n8n` optional profile), `.env.example`.
  - *AC*: `npm run typecheck`, `npm run lint`, and `npm run build` succeed cleanly.
- **P1-T2**: Core infrastructure: Zod environment validation (`src/lib/env.ts`), structured secret-redacting logger (`src/lib/logger.ts`), typed `AppError` & API response envelope (`src/core/errors/`), security primitives (RBAC matrix, AES-256-GCM encryption, SHA-256 service token helper, SSRF guard, sliding-window rate limiter).
  - *AC*: All primitives unit-tested with Vitest.
- **P1-T3**: PostgreSQL & Drizzle ORM foundation schema (`users`, `sessions`, `accounts`, `verifications`, `workspaces`, `roles`, `workspace_members`, `service_accounts`, `audit_logs`), generated SQL migrations, and idempotent development seed script.
  - *AC*: `drizzle-kit generate` creates clean SQL migration; schema compiles under strict TS; DB migration & seed verified against PostgreSQL (or documented if Docker daemon is offline).
- **P1-T4**: Authentication (Better Auth + Drizzle adapter), Server-side session & workspace guard, Service Account bearer authentication, RBAC permission checker, and Workspace/Members/Service Accounts/Audit Logs services, repositories, and `/api/v1/*` Route Handlers + `/api/health`.
  - *AC*: Full API envelope, Zod validation, workspace isolation, audit logging, and unit/integration tests pass.
- **P1-T5**: SaaS Admin Dashboard Shell (Vietnamese default + i18n dictionary, Light/Dark mode, responsive collapsible sidebar with all 20 navigation items, Workspace Switcher, Login/Register pages, real Overview metrics from DB, Settings & Workspace/Service-Account management UI, honest roadmap states on Phase 2–8 routes — zero fake buttons).
  - *AC*: All screens have loading, empty, error, and success states; auth protection redirects unauthenticated users to `/login`.
- **P1-T6**: Self-Review, Full Test Suite, Critic Pass, Refinement & Phase 1 Quality Gate.
  - *AC*: `typecheck`, `lint`, `vitest`, and `next build` all pass; `PROGRESS.md` updated; Phase 1 Final Report delivered.

## Phase 2 — AI Agent Engine (Next Session — Pending Approval)
- **P2-T1**: Model Provider Abstraction (`OpenAI`, `Gemini`, `Claude`, `MockAIProvider`) + encrypted provider credential storage.
- **P2-T2**: Agent Registry, Prompt Versioning, Tool Registry & Code-Enforced Tool Permission Gateway.
- **P2-T3**: Agent Executor (Zod input/output validation, timeout, cancellation, token/cost budgets, execution step logging).
- **P2-T4**: Agent Playground UI & Execution Logs UI + comprehensive tests.

## Phase 3 — 18 Marketing Agents & Knowledge Base
- **P3-T1**: Seed all 18 specialized Agents with production System Prompts, Zod schemas, and evaluation criteria.
- **P3-T2**: Agent Management UI (CRUD, clone, prompt version diff/rollback, model switching, tool/KB binding).
- **P3-T3**: Business Profile & Knowledge Base module (brands, products/services, pricing, personas, policies, document chunking & pgvector semantic search).

## Phase 4 — Content, SEO & Quality Gate
- **P4-T1**: Research Center, Trend Explorer, and Idea Center (deduplication + scoring).
- **P4-T2**: Content Studio (AI generation, versioning, platform previews) & SEO Center.
- **P4-T3**: 100-Point Content Evaluation Engine (Critic + QA hard-block rules), Revision Loop (max 5 -> `NEEDS_MANUAL_REVIEW`), Human Approval Queue, Content Calendar.

## Phase 5 — n8n Automation
- **P5-T1**: Versioned automation endpoints, idempotency middleware, HMAC webhook authentication + replay protection.
- **P5-T2**: Workflow Run tracking UI & 5 importable n8n workflow JSONs in `n8n/workflows/`.

## Phase 6 — Platform Integrations
- **P6-T1**: Integration health monitor, encrypted OAuth token lifecycle, explicit Mock Adapters when credentials are missing.
- **P6-T2**: Facebook (Meta Graph), TikTok, WordPress/Custom CMS, GA4 & GSC adapters + idempotent Publishing Jobs.

## Phase 7 — Lead Generation & CRM
- **P7-T1**: Lead capture, qualification & scoring engine, Kanban/Table CRM (`NEW` -> `WON`/`LOST`).
- **P7-T2**: Sales Assistant & Customer Care draft suggestions with human handoff.

## Phase 8 — Analytics & Growth
- **P8-T1**: Channel/content/conversion/AI-cost dashboards, daily/weekly/monthly reports, Growth Experiments.

## Phase 9 — Production Readiness
- **P9-T1**: Full security audit, performance review, Playwright E2E suite, production Docker + Nginx + HTTPS + Backup/Restore docs.
