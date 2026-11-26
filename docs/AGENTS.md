# AI Agent Engine & 18-Agent Team Specification

## 1. Shared AI Agent Engine (Phase 2)
The system uses **one unified, configurable Agent Engine** (`src/core/agent-engine/`) rather than 18 hardcoded implementations.

### Core Capabilities
- **Model Provider Abstraction (`src/core/ai/`)**: Adapters for OpenAI, Google Gemini, Anthropic Claude, and `MockAIProvider` (tests/offline dev). Model/provider selection is stored in DB config, never hardcoded in business logic.
- **Configuration Entity**: Each agent defines `id`, `workspaceId`, `name`, `slug`, `description`, `department`, `role`, `objective`, `responsibilities`, `systemPrompt`, `promptVersion`, `modelProvider`, `modelName`, `modelParams`, `inputSchemaKey`, `outputSchemaKey`, `knowledgeSourceIds`, `allowedTools`, `permissions`, `memoryConfig`, `evaluationCriteria`, `maxExecutionTimeMs`, `maxTokenBudget`, `maxCostBudgetUsd`, `status`.
- **Execution Lifecycle**:
  1. Validate caller permission & workspace ownership.
  2. Validate input against agent's Zod `inputSchema`.
  3. Retrieve scoped Knowledge Base context (if configured).
  4. Construct prompt with untrusted-input isolation wrappers.
  5. Execute model call with timeout, `AbortController`, token/cost budget checks, and tool-permission gateway.
  6. Validate structured output against Zod `outputSchema`.
  7. Persist execution record (`agent_executions`, `agent_execution_steps`, token usage, USD cost, latency). Never expose raw hidden chain-of-thought.

## 2. The 18 Default Marketing Agents (Seeded in Phase 3)

| # | Slug | Name | Department | Primary Output & Guardrail |
| --- | --- | --- | --- | --- |
| 01 | `marketing-director` | AI Marketing Director | Strategy | Daily/weekly strategy plan, agent task allocation, campaign evaluation |
| 02 | `market-researcher` | AI Market Researcher | Intelligence | Structured market/competitor/customer brief with explicit citations & evidence |
| 03 | `trend-hunter` | AI Trend Hunter | Intelligence | Verified trend opportunities ranked by brand fit; **never fabricates trend data** |
| 04 | `idea-generator` | AI Idea Generator | Ideation | ≥10 deduplicated scored ideas/day with hook, CTA, persona, channel |
| 05 | `content-writer` | AI Content Writer | Production | Brand-aligned Facebook, blog, and website copy; revises from Critic feedback |
| 06 | `seo-specialist` | AI SEO Specialist | SEO | Keywords, intent, topic clusters, briefs, on-page meta/headings/links; **no keyword stuffing or ranking guarantees** |
| 07 | `copywriter` | AI Copywriter | Production | Conversion-focused landing pages, hooks, headlines, CTAs, ad copy, A/B variants |
| 08 | `video-creator` | AI Video Creator | Production | TikTok script, storyboard, shot list, hook, captions, hashtags; **strictly distinguishes scripts from rendered video assets** |
| 09 | `facebook-manager` | AI Facebook Manager | Channels | Fanpage plan, posting slots, performance analysis, comment/DM reply drafts |
| 10 | `tiktok-manager` | AI TikTok Manager | Channels | TikTok schedule, video analytics, caption/script optimization |
| 11 | `website-manager` | AI Website Manager | Channels | Website content audit, refresh recommendations, landing page CRO suggestions |
| 12 | `lead-generation` | AI Lead Generation | Growth/CRM | ICP definition, lead magnets, funnel design, lead qualification & scoring; **no unauthorized scraping or spam** |
| 13 | `sales-assistant` | AI Sales Assistant | Sales/CRM | Needs analysis, consultative scripts, objection handling, next steps, **human handoff triggers** |
| 14 | `customer-care` | AI Customer Care | Support/CRM | FAQ reply drafts, ticket classification, care history tracking |
| 15 | `content-critic` | AI Content Critic | Governance | Independent critique identifying generic fluff, logic gaps, missing evidence, weak conversion, concrete fixes |
| 16 | `quality-assurance` | AI Quality Assurance | Governance | 100-pt rubric evaluation (`PASS` ≥85 & zero critical issues / `REVISE` / `BLOCKED`) |
| 17 | `data-analyst` | AI Data Analyst | Analytics | Channel/content/lead/conversion analysis; daily, weekly, monthly reports |
| 18 | `growth-optimizer` | AI Growth Optimizer | Analytics | Root-cause analysis of underperformers, growth experiments, next-day strategy optimizations |

## 3. Quality Gate Rubric (100 Points)
| Criterion | Max Score | Hard-Block Conditions (Override Score -> `BLOCKED`) |
| --- | --- | --- |
| Target Audience Fit | 20 | — |
| Practical Value | 20 | — |
| Engagement / Hook Strength | 15 | — |
| SEO / Platform Optimization | 15 | — |
| Conversion Potential (CTA/Offer) | 15 | — |
| Factual Accuracy | 10 | Hallucinated product specs, pricing, or unverified claims |
| Brand Consistency | 5 | Platform policy violation, missing publishing rights, unauthorized data |
| **Total** | **100** | Default PASS threshold: **≥ 85** and **zero critical issues** |
