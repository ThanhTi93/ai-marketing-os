# Product Requirements Document (PRD) — AI Marketing OS

## 1. Executive Summary
**AI Marketing OS** is a multi-tenant SaaS platform designed to orchestrate a specialized team of **18 AI Marketing Agents** under human governance. Its primary goal is **qualified lead generation and measurable revenue growth**, not vanity content volume. The architecture is built as a Modular Monolith ready to evolve into a broader **AI Workforce Platform**.

## 2. Target Users & Roles
| Role | Primary Goals | Key Permissions |
| --- | --- | --- |
| **Workspace Owner (`owner`)** | Own tenant billing, security, integrations, full governance | All permissions including workspace deletion, role/member & service account management |
| **Marketing Admin (`admin`)** | Configure AI agents, prompts, knowledge base, approve publishing, manage CRM | Manage agents, knowledge, content, approvals, integrations, leads, analytics |
| **Content Editor (`editor`)** | Run research, create/edit ideas & content, operate Agent Playground | Create/edit ideas, content, SEO briefs, execute allowed agents |
| **Quality Reviewer (`reviewer`)** | Audit content quality, review Critic/QA outputs, approve or request revisions | Read content/analytics, approve/reject content and approval requests |
| **Viewer (`viewer`)** | Inspect dashboards, analytics reports, calendar, and execution logs | Read-only access to workspace dashboards, content, and reports |
| **Automation Service Account (`service`)** | Execute scheduled n8n pipelines reliably without user sessions | Scoped API permissions per workflow (`agents:execute`, `workflows:write`, etc.) |

## 3. Core Capabilities & Phased MVP Definition

### MVP Definition (Phases 1–5)
To deliver business value quickly without over-engineering, the **MVP** comprises:
1. **Phase 1 — Foundation**: Multi-tenant auth, workspace isolation, RBAC, service accounts, audit logging, PostgreSQL + Drizzle migrations, Vietnamese SaaS dashboard shell (Light/Dark).
2. **Phase 2 — Shared AI Agent Engine**: Provider-agnostic AI runtime (OpenAI, Gemini, Claude, Mock), prompt versioning, structured Zod outputs, tool permission enforcement, budget/timeout controls, execution logs, Agent Playground.
3. **Phase 3 — 18 Marketing Agents & Business Knowledge Base**: Seeded 18 specialized agents with production prompts/schemas/criteria, Agent Management UI, Business Profile & Knowledge Base (brand voice, products, pricing, personas, policies).
4. **Phase 4 — Content, SEO & Quality Gate**: Research Center, Idea Center, Content Studio, SEO Center, 100-point Quality Gate (`PASS`/`REVISE`/`BLOCKED`), revision loop (max 5 cycles), human Approval Queue, Content Calendar.
5. **Phase 5 — n8n Automation**: Versioned `/api/v1/*` APIs, HMAC webhook verification + replay protection, idempotency, importable Daily Marketing Workflow JSON (`Asia/Ho_Chi_Minh`).

### Full Platform Scope (Phases 6–9)
- **Phase 6 — Platform Integrations**: Meta Graph API (Facebook), TikTok API, WordPress/Custom CMS Adapter, GA4 & Google Search Console (encrypted OAuth tokens, real health checks, explicit mock adapters when credentials are absent).
- **Phase 7 — Lead Generation & CRM**: Lead capture, qualification, rule + AI scoring, Kanban/Table CRM (`NEW` -> `WON`/`LOST`), Sales Assistant & Customer Care suggestions with human handoff.
- **Phase 8 — Analytics & Growth**: Channel/content/conversion/AI-cost analytics, daily/weekly/monthly reports, Growth Experiments, optimization feedback loop.
- **Phase 9 — Production Readiness**: Security audit, E2E test suite, production Docker + Nginx + HTTPS, backup/restore runbooks.

## 4. Non-Functional Requirements
- **Localization**: Vietnamese (`vi`) default UI; structured dictionary ready for multi-language (`en`, etc.).
- **Security**: Strict tenant isolation (`workspaceId`), server-side RBAC, encrypted credentials, SSRF/XSS/SQLi/prompt-injection defenses, audit trail.
- **Reliability**: Stateful multi-step workflows (no long-running monolithic HTTP requests), idempotent API mutations, explicit error codes, bounded retries.
- **Observability**: Correlation IDs (`x-correlation-id`), structured server logging (secret-redacted), AI token & USD cost tracking per execution.
- **Honesty & Compliance**: No fabricated trends/metrics, no spam/unauthorized scraping, no fake connected states when platform credentials are missing.

## 5. Key Risks & Mitigations
| Risk | Impact | Mitigation |
| --- | --- | --- |
| Hallucinated pricing/product facts | Brand & legal damage | Mandatory Knowledge Base grounding + QA hard-block rule for factual inaccuracies |
| Runaway AI token/cost loops | Unexpected API bills | Hard token & cost budgets per agent/run + max 5 revision loops -> `NEEDS_MANUAL_REVIEW` |
| Platform API rejection (Meta/TikTok) | Publishing failures | Official OAuth only, explicit permission scopes, mock adapter mode clearly badged until approved |
| Prompt injection via web/comments | Unauthorized tool calls | Untrusted data delimiters + strict tool allowlist enforced in code, never by prompt alone |
| Multi-tenant data leak | Critical security incident | Repository-level mandatory `workspaceId` scoping + automated isolation tests |
