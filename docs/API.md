# API Specification — AI Marketing OS

## 1. Conventions & Standards
- **Base Path**: `/api/v1` for all versioned application & automation REST APIs; `/api/auth/*` reserved for Better Auth; `/api/health` for liveness/readiness.
- **Correlation ID**: Every request accepts `x-correlation-id` (or generates a UUID v4) and returns it in the `x-correlation-id` response header and JSON `meta.correlationId`.
- **Idempotency**: Mutating automation endpoints accept `Idempotency-Key` header (enforced in DB in Phase 5+; supported in response metadata from Phase 1).
- **Content-Type**: `application/json; charset=utf-8`.
- **Validation**: All request bodies, query params, and route params are validated via Zod schemas before reaching the service layer.

## 2. Standard Response Envelope

### Success
```json
{
  "success": true,
  "data": {},
  "meta": {
    "correlationId": "uuid",
    "timestamp": "2026-11-24T07:45:00.000Z"
  }
}
```

### Error
```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "Bạn không có quyền thực hiện thao tác này.",
    "details": []
  },
  "meta": {
    "correlationId": "uuid",
    "timestamp": "2026-11-24T07:45:00.000Z"
  }
}
```

### Standard Error Codes
| HTTP Status | Error Code | Meaning |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Zod schema validation failed |
| `401` | `UNAUTHORIZED` | Missing, invalid, expired, or revoked session / service token |
| `403` | `FORBIDDEN` | Authenticated actor lacks required workspace membership or RBAC permission |
| `404` | `NOT_FOUND` | Resource does not exist within the actor's workspace |
| `409` | `CONFLICT` | Duplicate slug, email, or idempotency conflict |
| `429` | `RATE_LIMITED` | Rate limit exceeded |
| `500` | `INTERNAL_ERROR` | Unexpected server error (stack trace never leaked to client) |

## 3. Authentication Modes
1. **Human Session**: HttpOnly Secure SameSite=Lax cookie managed by Better Auth (`/api/auth/*`). Active workspace passed via `x-workspace-id` header or route param and verified against `workspace_members`.
2. **Service Account (n8n / Automation)**: `Authorization: Bearer amos_sk_<token>` header. Token is SHA-256 hashed, matched against active non-expired `service_accounts`, and pinned strictly to its `workspace_id` and granted `scopes`.

## 4. Phase 1 Endpoints (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `GET` | `/api/health` | Public | None | Liveness + PostgreSQL connectivity check |
| `ALL` | `/api/auth/[...all]` | Public/Session | Better Auth | Sign up, sign in, sign out, session retrieval |
| `GET` | `/api/v1/workspaces` | Session | Authenticated | List workspaces the current user belongs to |
| `POST` | `/api/v1/workspaces` | Session | Authenticated | Create a new workspace (assigns creator as `owner`) |
| `GET` | `/api/v1/workspaces/[workspaceId]` | Session / Service | `workspace:read` | Fetch workspace details & active member role |
| `PATCH` | `/api/v1/workspaces/[workspaceId]` | Session | `workspace:manage` | Update workspace name, timezone, locale |
| `GET` | `/api/v1/workspaces/[workspaceId]/members` | Session | `members:read` | List workspace members and roles |
| `POST` | `/api/v1/workspaces/[workspaceId]/members` | Session | `members:manage` | Add an existing user to workspace with role |
| `GET` | `/api/v1/workspaces/[workspaceId]/service-accounts` | Session | `service_accounts:manage` | List n8n/service accounts (prefix & metadata only, never raw token) |
| `POST` | `/api/v1/workspaces/[workspaceId]/service-accounts` | Session | `service_accounts:manage` | Create scoped service account (returns raw token once) |
| `DELETE` | `/api/v1/workspaces/[workspaceId]/service-accounts/[accountId]` | Session | `service_accounts:manage` | Revoke a service account immediately |
| `GET` | `/api/v1/workspaces/[workspaceId]/audit-logs` | Session / Service | `audit:read` | Query paginated workspace audit trail |

## 5. Phase 2 Endpoints — AI Agent Engine (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/workspaces/[workspaceId]/ai-providers` | Session / Service | `agents:read` | List workspace AI providers (never returns plaintext API keys) |
| `POST` | `/api/v1/workspaces/[workspaceId]/ai-providers` | Session | `agents:manage` | Upsert AI provider config with AES-256-GCM encrypted key & HTTPS SSRF guard |
| `GET` | `/api/v1/workspaces/[workspaceId]/agents` | Session / Service | `agents:read` | List configured AI agents in workspace |
| `POST` | `/api/v1/workspaces/[workspaceId]/agents` | Session | `agents:manage` | Create AI agent with initial Prompt v1 & validated allowlists |
| `GET` | `/api/v1/workspaces/[workspaceId]/agents/[agentId]` | Session / Service | `agents:read` | Fetch agent config and full prompt version history |
| `PATCH` | `/api/v1/workspaces/[workspaceId]/agents/[agentId]` | Session | `agents:manage` | Update model, budgets, allowed tools, or agent status |
| `POST` | `/api/v1/workspaces/[workspaceId]/agents/[agentId]/prompts` | Session | `agents:manage` | Publish new immutable System Prompt version |
| `POST` | `/api/v1/workspaces/[workspaceId]/agents/[agentId]/execute` | Session / Service | `agents:execute` | Execute agent through Shared Agent Engine (supports prompt version testing) |
| `GET` | `/api/v1/workspaces/[workspaceId]/agent-executions` | Session / Service | `agents:read` | Paginated execution logs + aggregate token & USD cost summary |
| `GET` | `/api/v1/workspaces/[workspaceId]/agent-executions/[executionId]` | Session / Service | `agents:read` | Detailed execution record with ordered steps & evaluations |
| `POST` | `/api/v1/workspaces/[workspaceId]/agent-executions/[executionId]/evaluate` | Session | `agents:execute` | Submit human score (0–100), verdict (`PASS`/`REVISE`/`BLOCKED`), feedback |

## 6. Phase 3 Endpoints — 18 Marketing Agents, Business Profile & Knowledge Base (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/workspaces/[workspaceId]/agents/seed-defaults` | Session | `agents:manage` | Idempotently seed all 18 default AI Marketing Agents & core KB |
| `POST` | `/api/v1/workspaces/[workspaceId]/agents/[agentId]/clone` | Session | `agents:manage` | Clone an agent with its active System Prompt |
| `GET/PUT` | `/api/v1/workspaces/[workspaceId]/business-profile` | Session / Service | `knowledge:read` / `knowledge:manage` | Read full Business Profile / upsert Brand, Voice, Guidelines & Policies |
| `POST/DELETE` | `/api/v1/workspaces/[workspaceId]/business-profile/offerings` (`/[offeringId]`) | Session | `knowledge:manage` | Manage products, services & pricing tiers |
| `POST/DELETE` | `/api/v1/workspaces/[workspaceId]/business-profile/personas` (`/[personaId]`) | Session | `knowledge:manage` | Manage Customer Personas |
| `POST/DELETE` | `/api/v1/workspaces/[workspaceId]/business-profile/competitors` (`/[competitorId]`) | Session | `knowledge:manage` | Manage Competitor profiles |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/knowledge-bases` | Session / Service | `knowledge:read` / `knowledge:manage` | List / create categorized Knowledge Bases |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/knowledge-documents` | Session / Service | `knowledge:read` / `knowledge:manage` | List / create documents with automatic overlapping chunking |
| `PATCH/DELETE` | `/api/v1/workspaces/[workspaceId]/knowledge-documents/[documentId]` | Session | `knowledge:manage` | Update document (bumps version & re-chunks), archive/restore, or delete |
| `POST` | `/api/v1/workspaces/[workspaceId]/knowledge/search` | Session / Service | `knowledge:read` | Search active workspace chunks (accent-insensitive Vietnamese ranking) |

## 7. Phase 4 Endpoints — Research, Trends, Ideas, Content Studio, Quality Gate, Calendar & SEO (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/research` | Session / Service | `content:read` / `content:write` + `agents:execute` | List reports / run AI Market Researcher |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/trends` | Session / Service | `content:read` / `content:write` (+ `agents:execute` for AI) | List trends / discover via AI Trend Hunter or add manually (SSRF-checked) |
| `PATCH` | `/api/v1/workspaces/[workspaceId]/trends/[trendId]` | Session / Service | `content:write` | Update trend status (`new`, `shortlisted`, `used`, `dismissed`) |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/campaigns` | Session | `content:read` / `content:write` | List / create multi-channel marketing campaigns |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/ideas` | Session / Service | `content:read` / `content:write` + `agents:execute` | List / generate scored ideas with Vietnamese normalized deduplication |
| `PATCH` | `/api/v1/workspaces/[workspaceId]/ideas/[ideaId]` | Session / Service | `content:write` | Update idea status (`new`, `selected`, `in_production`, `rejected`) |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/contents` | Session / Service | `content:read` / `content:write` (+ `agents:execute` for AI) | List / create content via AI or manual draft (v1) |
| `GET` | `/api/v1/workspaces/[workspaceId]/contents/[contentId]` | Session / Service | `content:read` | Fetch content item with versions, reviews & approval history |
| `POST` | `/api/v1/workspaces/[workspaceId]/contents/[contentId]/versions` | Session | `content:write` | Append immutable manual version (invalidates prior approval & cancels scheduled calendar slots) |
| `POST` | `/api/v1/workspaces/[workspaceId]/contents/[contentId]/review` | Session / Service | `content:review` or `content:write` | Run 100-Point Quality Gate (AI QA if `agents:execute`, fail-closed) |
| `POST` | `/api/v1/workspaces/[workspaceId]/contents/[contentId]/revise` | Session / Service | `content:write` + `agents:execute` | Bounded AI Revision Loop (max 5 cycles -> `needs_manual_review`) + automatic re-review |
| `POST` | `/api/v1/workspaces/[workspaceId]/contents/[contentId]/approve` | Session (Human Only) | `content:approve` | Approve (`pending_approval` with verified `PASS` review only) or Reject |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/calendar` | Session | `publishing:read` / `publishing:execute` or `content:approve` | List / schedule strictly latest `APPROVED` version into Content Calendar |
| `DELETE` | `/api/v1/workspaces/[workspaceId]/calendar/[entryId]` | Session | `publishing:execute` or `content:approve` | Cancel a `scheduled` calendar entry |
| `GET/POST/DELETE` | `/api/v1/workspaces/[workspaceId]/seo/keywords` (`/[keywordId]`) | Session | `content:read` / `content:write` | Manage SEO keywords with Search Intent, Topic Cluster & SSRF-safe target URL |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/seo/briefs` | Session / Service | `content:read` / `content:write` + `agents:execute` | List / generate AI SEO Content Briefs |

## 8. Phase 5 Endpoints — n8n Automation, Workflow Runs, Idempotency & HMAC Webhooks (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/workflows` | Session / Service (`GET`) | `workflows:read` / `workflows:write` | List workflows, deliveries & metrics / idempotently seed 5 default n8n workflows |
| `PATCH` | `/api/v1/workspaces/[workspaceId]/workflows/[workflowId]` | Session | `workflows:write` | Enable/disable, update schedule/timezone/HTTPS webhook URL, or rotate per-workflow HMAC secret (`Cache-Control: no-store`, shown once) |
| `GET` | `/api/v1/workspaces/[workspaceId]/workflows/templates/[slug]` | Session / Service | `workflows:read` | Download allowlisted credential-free n8n workflow JSON from `n8n/workflows/` |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/workflow-runs` | Session / Service | `workflows:read` / `workflows:write` | List / start workflow runs with two-phase DB-backed `Idempotency-Key` protection |
| `GET/PATCH` | `/api/v1/workspaces/[workspaceId]/workflow-runs/[runId]` | Session / Service | `workflows:read` / `workflows:write` | Inspect / update step logs, status (terminal states protected against regression) & summary |
| `POST` | `/api/v1/workspaces/[workspaceId]/webhooks/n8n` | HMAC-SHA256 (`x-amos-timestamp`, `x-amos-delivery-id`, `x-amos-signature`) | Enabled workflow secret in workspace | Replay-protected, streaming-bounded (<=256KB), transactional inbound n8n webhook |

## 9. Phase 6 Endpoints — Platform Integrations & Idempotent Publishing Queue (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/integrations` | Session / Service (`GET`) | `publishing:read` / `integrations:manage` | List safe integration DTOs (never leaks secrets) / create Facebook, TikTok, Website CMS, GA4, or GSC connection (`MOCK_SANDBOX` or AES-256-GCM encrypted `LIVE`) |
| `PATCH/DELETE` | `/api/v1/workspaces/[workspaceId]/integrations/[integrationId]` | Session | `integrations:manage` | Rotate credentials, toggle status/mode, update endpoint (anti-exfiltration check requires re-entering credentials on endpoint change), or remove integration |
| `GET` | `/api/v1/workspaces/[workspaceId]/integrations/health` | Session / Service | `publishing:read` | Workspace-wide integration health summary counts & per-channel status |
| `POST` | `/api/v1/workspaces/[workspaceId]/integrations/[integrationId]/health` | Session / Service | `integrations:manage` or `publishing:execute` | Run real upstream or `MOCK_SANDBOX` health probe (DNS-pinned HTTPS for Website CMS, graceful handling of decryption errors) |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/publishing/jobs` | Session / Service | `publishing:read` / `publishing:execute` | List publishing jobs with `attempts` history / execute idempotent publishing strictly for human-`APPROVED` latest content version (`confirmLivePublish: true` required for human LIVE) |
| `POST` | `/api/v1/workspaces/[workspaceId]/publishing/jobs/[jobId]/retry` | Session / Service | `publishing:execute` | Bounded retry (max 3 attempts, re-verifies Approval Gate, mode parity & LIVE confirmation, preserves `mediaUrl`) or `action: "recover_stale"` for jobs stuck in `publishing` > 2 min |

## 10. Phase 7 Endpoints — Lead Generation, CRM Pipeline & AI Sales/CSKH Drafts (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/leads` | Session / Service | `leads:read` / `leads:manage` | List leads (with stage/tier/handoff/search filters & KPI metrics) / capture lead with normalized phone/email deduplication, cross-workspace campaign check & `Idempotency-Key` |
| `GET/PATCH/DELETE` | `/api/v1/workspaces/[workspaceId]/leads/[leadId]` | Session / Service (`DELETE` & `resolveHandoff` Human Only) | `leads:read` / `leads:manage` | Fetch lead detail (activities, status history, conversations) / update lead, transition pipeline stage (records `lead_status_history`), resolve human handoff / delete lead |
| `POST` | `/api/v1/workspaces/[workspaceId]/leads/[leadId]/qualify` | Session / Service | `leads:manage` (+ `agents:execute` for AI) | Run deterministic BANT or AI `lead-generation` qualification (`crm_guidance_v1`) with mandatory deterministic handoff safety net |
| `POST` | `/api/v1/workspaces/[workspaceId]/leads/[leadId]/activities` | Session / Service | `leads:manage` | Log manual CRM activity (`note`, `call`, `email`, `meeting`) |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/leads/[leadId]/conversations` | Session / Service | `leads:read` / `leads:manage` | List / create multi-channel customer conversations with automatic escalation detection |
| `POST` | `/api/v1/workspaces/[workspaceId]/conversations/[conversationId]/suggest-reply` | Session / Service | `leads:manage` + `agents:execute` | Generate structured `agent_draft` (`pending_review`, never auto-sent) via `sales-assistant` or `customer-care` agent + objection handlers, next steps & handoff flag |
| `POST` | `/api/v1/workspaces/[workspaceId]/conversations/[conversationId]/messages` | Session / Service (`review_draft`, `add_human_reply`, `resolve_handoff` Human Only) | `leads:manage` | Record customer message or human-reviewed draft decision (`approve_ready`, `mark_logged_sent`, `reject`) & handoff resolution |

## 11. Phase 8 Endpoints — Analytics, Growth Optimizer & 1-Click Auto-Pilot (Implemented Now)
| Method | Endpoint | Auth | Permission | Purpose |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/workspaces/[workspaceId]/business-profile/analyze-urls` | Session (Human Only) | `knowledge:manage` | Safely scan public Website / Facebook Page / TikTok URLs (DNS-pinned SSRF guard), synthesize Business Profile suggestions & optionally save auto-chunked Knowledge Document |
| `POST` | `/api/v1/workspaces/[workspaceId]/integrations/[integrationId]/analyze-plan` | Session / Service | `agents:execute` | Scan connected Website / Facebook Page / TikTok channel, save audit to Knowledge Base, run AI strategist for tailored 30-day Growth Plan, auto-generate channel ideas & growth experiments, and persist plan in integration metadata |
| `GET` | `/api/v1/workspaces/[workspaceId]/analytics/overview` | Session / Service | `analytics:read` | Cross-module live PostgreSQL analytics snapshot (content, publishing, CRM conversion, AI token/USD cost, channel CTR/ROAS, growth experiments) |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/analytics/metrics` | Session / Service | `analytics:read` / `content:write` | List / upsert daily channel performance metrics (`daily_metrics`) |
| `GET/POST` | `/api/v1/workspaces/[workspaceId]/analytics/reports` | Session / Service | `analytics:read` (+ `agents:execute` for AI) | List / generate daily, weekly, or monthly reports via `data-analyst` / `growth-optimizer` (`analytics_report_v1`) and auto-propose Growth Experiments |
| `GET/POST/PATCH` | `/api/v1/workspaces/[workspaceId]/analytics/experiments` (`/[experimentId]`) | Session / Service | `analytics:read` / `content:write` | Manage Growth Experiments (`proposed`, `running`, `won`, `inconclusive`, `stopped`) |
| `POST` | `/api/v1/workspaces/[workspaceId]/automation/daily-cycle` | Session / Service | `agents:execute` + `content:write` | 1-click Auto-Pilot Daily Cycle (`Idempotency-Key` protected): Website sync -> Market Research -> Deduplicated Ideas -> Content + 100-pt Quality Gate (stops at Human Approval) -> Daily Growth Report |
