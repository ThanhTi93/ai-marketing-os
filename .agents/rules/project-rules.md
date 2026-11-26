# AI Marketing OS — Workspace Engineering Guardrails

1. Always read `docs/PROGRESS.md` and `AGENTS.md` before starting any implementation task.
2. Keep every workspace database query scoped by `workspaceId` verified server-side against the authenticated user or service account.
3. Never hardcode AI providers, model names, secrets, or demo data posing as production data.
4. Never import server-only modules (`src/database/*`, `src/core/security/*`, `src/lib/env.ts`) into `"use client"` components.
5. Do not add Express, NestJS, Redis, BullMQ, or microservices without an approved ADR in `docs/DECISIONS.md`.
6. Every API route under `/api/v1/*` must validate inputs with Zod, enforce RBAC, propagate `x-correlation-id`, and return the standard `{ success, data | error, meta }` envelope.
7. Every completed task must pass `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` with real terminal output.
