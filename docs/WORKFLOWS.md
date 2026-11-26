# Automation & n8n Workflows Specification

## 1. Orchestration Architecture
- **n8n** handles cron triggers, step sequencing, conditional branching, bounded retries on transient HTTP `5xx`/`429` errors, human approval waits, and scheduled reporting.
- **Next.js** owns all business state and executes discrete, bounded steps via `/api/v1/*`. No single HTTP call runs the entire daily pipeline.
- **Timezone**: `Asia/Ho_Chi_Minh` (configurable per workspace).
- **Security**: n8n authenticates using a dedicated workspace-scoped **Service Account** (`Authorization: Bearer amos_sk_...`). Inbound webhooks to Next.js require HMAC-SHA256 signature + timestamp freshness + unique delivery ID replay check. Workflow JSON exports stored in `n8n/workflows/` NEVER contain credentials.

## 2. Daily Marketing Workflow (10 Steps — Implemented in Phase 5)
```mermaid
flowchart TD
  S1["1. Analyze Yesterday Data"] --> S2["2. Market, Trend & Competitor Research"]
  S2 --> S3["3. Generate 10 Ideas & Select Top 3"]
  S3 --> S4["4. Produce FB, TikTok Script & SEO Content"]
  S4 --> S5["5. Optimize Hook, SEO, CTA & Brand Voice"]
  S5 --> S6["6. Critic & QA Review (100-pt Quality Gate)"]
  S6 -->|"REVISE & loop < 5"| S7["7. Revise Content & Log Version"]
  S7 --> S6
  S6 -->|"loop >= 5 or BLOCKED"| Manual["NEEDS_MANUAL_REVIEW"]
  S6 -->|"PASS (>=85, 0 critical)"| S8["8. Create Human Approval Request"]
  S8 -->|"Approved"| S9["9. Schedule & Publish (Idempotent)"]
  S9 --> S10["10. Collect Analytics & Next-Day Strategy"]
```

## 3. Planned Importable n8n Workflows (`n8n/workflows/`)
1. `01-daily-marketing-pipeline.json` — Scheduled daily execution (`Asia/Ho_Chi_Minh`).
2. `02-content-review-revision-loop.json` — Bounded revision loop (max 5 cycles or configured budget cap) escalating to `NEEDS_MANUAL_REVIEW`.
3. `03-approved-content-publisher.json` — Polls/receives approved scheduled jobs, calls `/api/v1/publishing/jobs` with idempotency key, verifies external post ID.
4. `04-daily-analytics-report.json` — Aggregates channel/content/lead/AI-cost metrics and generates daily summary.
5. `05-workflow-error-handler.json` — Captures failed workflow steps, logs structured failure events back to Next.js `workflow_runs`, and notifies operators.
