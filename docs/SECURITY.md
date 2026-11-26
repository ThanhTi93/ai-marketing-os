# Security Architecture & Threat Model — AI Marketing OS

## 1. Defense-in-Depth Controls

### Authentication & Session Security
- **Human Auth**: Better Auth backed by PostgreSQL `sessions` table. Passwords hashed via strong scrypt KDF.
- **Cookies**: `HttpOnly`, `SameSite=Lax`, `Secure` in production (`NODE_ENV=production`).
- **Session Revocation**: Immediate DB session deletion on sign-out or compromised session.
- **Service-to-Service Auth**: Scoped API keys (`amos_sk_<32-byte-random-hex>`) hashed with SHA-256 before storage; constant-time comparison (`crypto.timingSafeEqual`) during verification; raw token displayed only once at creation.

### Authorization & Multi-Tenant Isolation
- **RBAC Matrix** (`src/core/security/permissions.ts`):
  - `owner`: full control (`*`).
  - `admin`: workspace settings, agents, knowledge, content, approvals, integrations, leads, analytics, audit read.
  - `editor`: create/edit research, ideas, content, SEO, run allowed agents.
  - `reviewer`: read content/analytics, approve/reject content and approval queues.
  - `viewer`: read-only access.
- **Server-Side Enforcement**: Every Route Handler and Server Action resolves the actor and calls `requireWorkspaceAccess(actor, workspaceId, permission)` before executing business logic.
- **Role Hierarchy Enforcement**: `canManageTargetRole` enforces vertical privilege boundaries so `admin` cannot assign or remove `owner`/`admin` roles; owner removal runs inside a PostgreSQL `FOR UPDATE` transaction preventing last-owner race conditions.
- **CSRF Defense-in-Depth**: Cookie-authenticated mutating `/api/v1/*` routes validate `Origin` / `Sec-Fetch-Site` and require `Content-Type: application/json`.
- **Repository Guard**: All tenant repository methods require `workspaceId` explicitly so cross-tenant IDOR cannot occur even if a caller guesses a valid UUID from another workspace.

### Secret & Credential Protection
- **Encryption at Rest** (`src/core/security/encryption.ts`): Authenticated encryption using **AES-256-GCM** with random 12-byte IV per ciphertext and 32-byte master key (`ENCRYPTION_MASTER_KEY`). Used for AI provider API keys (Phase 2) and platform OAuth tokens (Phase 6).
- **Log Redaction** (`src/lib/logger.ts`): Automatic stripping/masking of keys matching `password`, `token`, `secret`, `authorization`, `cookie`, `apiKey`, `accessToken`, `refreshToken`.

### Application & Network Hardening
- **Input Validation**: Strict Zod validation on all API inputs and environment variables.
- **SQL Injection Prevention**: 100% parameterized Drizzle ORM queries (no raw string interpolation).
- **XSS Prevention**: React auto-escaping; any future rich-text/HTML preview must pass through strict sanitization.
- **SSRF Prevention** (`src/core/security/ssrf.ts`): Outbound fetch/webhook URL validator blocking non-HTTP(S) schemes, `localhost`, loopback (`127.0.0.0/8`, `::1`), link-local/cloud metadata (`169.254.169.254`), and RFC1918 private IP ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`).
- **Rate Limiting** (`src/core/security/rate-limit.ts`): Sliding-window in-memory rate limiter for auth endpoints and `/api/v1/*` routes (upgradeable to shared store when multi-instance scaling is needed).
- **Webhook Replay Protection** (Phase 5): HMAC-SHA256 signature verification (`x-webhook-signature`), timestamp freshness window (±5 minutes), and unique `delivery_id` persistence in `webhook_events`.
- **Security Headers** (`next.config.ts`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.

### AI-Specific Security (Phase 2+)
- **Prompt Injection Defense**: External/untrusted content (web pages, comments, uploaded files) is wrapped in explicit data delimiters and passed as user/context data, never merged into system instructions.
- **Tool Permission Enforcement**: Tool execution checks `agent_tool_permissions` in TypeScript code before invoking any tool.
- **Self-Modification Prevention**: Agents cannot invoke tools that mutate their own `system_prompt`, `permissions`, or `budgets`.
- **Cost & Token Guardrails**: Hard caps per execution and per daily workflow run prevent runaway spend.
- **Human-in-the-Loop Gates**: Live publishing, customer outbound messaging, and destructive admin actions require explicit human approval or elevated RBAC permissions.

## 2. Audit Logging
Every sensitive action writes an immutable row to `audit_logs`:
- Workspace creation/updates, member additions/role changes, service account creation/revocation, failed permission checks on critical actions, prompt edits (Phase 2), content approvals (Phase 4), publishing jobs (Phase 6).
