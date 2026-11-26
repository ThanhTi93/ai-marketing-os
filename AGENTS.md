# AI MARKETING OS — MANDATORY DEVELOPMENT RULES

This file is the authoritative instruction set for every AI agent and engineer working in this repository. Read `docs/PROGRESS.md` first at the start of any session to resume accurately without re-analyzing the project.

## 1. Architecture & Boundaries
- **Modular Monolith**: Single Next.js App Router repository (`src/app`, `src/modules`, `src/core`, `src/integrations`, `src/database`).
- **No Separate Backend**: Do NOT introduce Express, NestJS, Microservices, Redis, or BullMQ unless an approved ADR in `docs/DECISIONS.md` explicitly authorizes it.
- **Next.js vs n8n**: Next.js is the source of truth for business data, auth, RBAC, Agent Engine, and domain APIs. n8n handles scheduling, orchestration, retries, approval waits, and workflow triggers via versioned `/api/v1/*` endpoints. Do NOT rebuild a workflow engine inside Next.js.
- **No Fat Routes or Components**: Route Handlers and Server Actions validate input, enforce auth/RBAC, delegate to `src/modules/*/service.ts`, and format responses. Database queries belong in `src/modules/*/repository.ts` or `src/database/`.
- **Server/Client Isolation**: Never import `server-only` modules (`src/database/*`, `src/core/security/*`, env secrets, AI provider clients) into Client Components. Prefer Server Components by default; mark `"use client"` only for interactive leaves.

## 2. TypeScript, Code Quality & Honesty
- TypeScript `strict: true` everywhere. Never use arbitrary `any`, `@ts-ignore`, or `@ts-expect-error` to silence errors.
- Never disable ESLint, TypeScript checks, or weaken tests to pass builds.
- Never ship fake/decorative buttons, mock success states masquerading as real integrations, or placeholder implementations for completed tasks.
- Every UI view must implement loading, empty, error, and success states.
- Default UI language is **Vietnamese (`vi`)** with i18n-ready message dictionary architecture (`src/lib/i18n/`). Support Light & Dark mode and responsive desktop/tablet/mobile layouts.

## 3. Security & Privacy (Non-Negotiable)
- **Workspace Isolation**: Every tenant-scoped query MUST filter by `workspaceId` verified against the authenticated actor's membership/scope on the server.
- **Server-Side RBAC**: Always check permissions server-side (`requirePermission`) before mutating or reading sensitive workspace data.
- **Secret Hygiene**: Never store API keys, OAuth tokens, or passwords in plaintext. Encrypt third-party credentials at rest (AES-256-GCM) and hash service account API tokens (SHA-256). Never log secrets, passwords, tokens, or sensitive PII.
- **Untrusted External Input**: Treat scraped web pages, uploaded docs, social comments, and webhooks as untrusted data. Never allow external text to override Agent System Prompts, permissions, or tool allowlists.
- **Approval Gates**: Publishing content, sending customer messages, deleting tenant data, and modifying critical permissions require explicit authorization and approval controls.

## 4. AI Agent Engine Rules (Phase 2+)
- Use a single configurable **Agent Engine** (`src/core/agent-engine/`) with provider abstraction (`src/core/ai/`). Never hardcode providers or model names inside business logic.
- Enforce tool allowlists, token budgets, cost budgets, timeouts, structured output validation (Zod), and execution logging on every run.
- Never expose or request raw hidden chain-of-thought; log only decision summaries, tool invocations, and validated outputs.
- Use `MockAIProvider` in unit/integration tests so CI runs deterministically at zero API cost.

## 5. Development Workflow & Quality Gate
- Follow the phased roadmap in `docs/ROADMAP.md` and update `docs/PROGRESS.md` after completing every task.
- For every task, run the Self-Improvement Loop: **Plan -> Implement -> Self Review -> Test -> Critic -> Refine -> Revalidate -> Quality Gate** (max 5 loops; escalate to `NEEDS_REVIEW` if blocked).
- A task is DONE only when `npm run typecheck`, `npm run lint`, relevant `vitest` tests, and `npm run build` succeed with real terminal evidence.
- Request explicit user approval before destructive migrations, deleting real data, pushing to remote Git, publishing live posts, sending real customer messages, or production deployment.
