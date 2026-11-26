# Testing Strategy & Verification Plan

## 1. Test Pyramid & Tooling
- **Static Analysis**: `tsc --noEmit` (TypeScript Strict Mode) + ESLint (`npm run lint`).
- **Unit Tests (`tests/unit/`)**: Vitest — pure domain logic, Zod schemas, RBAC matrix, encryption/decryption, token hashing, SSRF validator, rate limiter, error serializer, Quality Gate scoring (Phase 4).
- **Integration Tests (`tests/integration/`)**: Vitest — Route Handlers, Service + Repository flows, workspace isolation, service account auth, API error envelopes, mock AI execution (Phase 2+).
- **End-to-End Tests (`tests/e2e/`)**: Playwright (Phase 4 & Phase 9) — login, workspace creation/switching, Agent Playground, Content Studio approval workflow, CRM Kanban.
- **Build Verification**: `npm run build` (Next.js production build) must pass with zero warnings/errors bypassing type/lint checks.

## 2. Deterministic AI & External Integration Testing
- All CI and local default test runs use `MockAIProvider` and explicit mock platform adapters (zero API spend, deterministic assertions).
- Live provider/platform integration tests are isolated under `tests/live/` and gated behind explicit opt-in env flags (`RUN_LIVE_AI_TESTS=true`), never run in default `npm test`.

## 3. Mandatory Test Coverage Matrix (Across Phases)
| Domain | Phase | Required Assertions |
| --- | --- | --- |
| Auth & Session | Phase 1 | Sign-up/login validation, unauthenticated rejection (`401`), session check |
| RBAC & Authorization | Phase 1 | Role permission matrix (`owner`/`admin`/`editor`/`reviewer`/`viewer`), `403` enforcement |
| Workspace Isolation | Phase 1 | Cross-workspace access denied (`403`/`404`), service account pinned to own workspace |
| Security Primitives | Phase 1 | AES-256-GCM round-trip + tamper detection, SHA-256 service token verify, SSRF private IP blocking, rate-limit window, secret log redaction |
| API Error Handling | Phase 1 | Zod validation `400`, `AppError` mapping, correlation ID propagation, no leaked stack traces |
| DB Integrity | Phase 1+ | Migrations apply cleanly, unique constraints & FKs enforced, idempotent seed |
| Agent Engine | Phase 2 | Input/output Zod validation, tool permission denial, token/cost budget cap, provider error handling |
| Content & Quality Gate | Phase 4 | Rubric scoring, hard-block override, revision loop cap (max 5 -> `NEEDS_MANUAL_REVIEW`), approval gate |
| Webhooks & Publishing | Phase 5–6 | HMAC signature verify, replay rejection, publishing permission check, duplicate publishing idempotency |
| Lead Qualification | Phase 7 | Rule/AI scoring determinism, CRM state transitions, audit history |
