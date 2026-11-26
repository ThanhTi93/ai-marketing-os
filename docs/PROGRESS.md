# Project Progress — AI Marketing OS

> **Last Updated**: 2026-11-25
> **Current Phase**: **Phase 6 — Platform Integrations & Idempotent Publishing Queue (DONE — Critic Audited & Quality Gate Passed)**
> **Next Phase**: **Phase 7 — Lead Generation & CRM** (Chờ xác nhận).

## Completed Tasks
- [x] **Phase 0 (P0-T1 -> P0-T4)**: Khảo sát môi trường, 11 tài liệu kỹ thuật trong `docs/`, `AGENTS.md`, `.agents/rules/project-rules.md`, ADR-001 -> ADR-007.
- [x] **Phase 1 (P1-T1 -> P1-T6)**: Next.js 15.5 App Router, TypeScript Strict, Tailwind CSS v4, PostgreSQL 16 + Drizzle ORM (`0000_wooden_nomad.sql`, 9 bảng), Better Auth DB sessions, RBAC 5 vai trò + phân cấp quyền, Service Accounts (SHA-256), Audit Logging, Admin Dashboard tiếng Việt, Docker Compose full-stack verified live.
- [x] **Phase 2 (P2-T1 -> P2-T4)**: Shared AI Agent Engine (`0001_slippery_vargas.sql`, 6 bảng), Model Provider Abstraction (OpenAI, Gemini, Claude, Mock), AES-256-GCM key storage, Tool Registry & Permission Gateway, Multi-turn Tool Calling, Token/Cost Budgets, Timeout/Cancel, Prompt Versioning, Agent Playground & Execution Logs.
- [x] **Phase 3 (P3-T1 -> P3-T3 & Critic)**: Trọn bộ 18 Default AI Marketing Agents (`0002_smooth_kronos.sql`, 7 bảng), AI Workforce (`/ai-workforce`), Business Profile (`/business-profile`), Knowledge Base (`/knowledge-base`) với auto-chunking & tự động nạp Grounding Context vào Agent Engine.
- [x] **Phase 4 (P4-T1 -> P4-T3 & Critic)**: Research Center, Trend Explorer, Idea Center (deduplication), Content Studio (versioning + xem trước đa kênh), 100-Point Quality Gate Engine, Bounded Revision Loop (max 5 -> `NEEDS_MANUAL_REVIEW`), Human Approval Queue, Content Calendar & SEO Center (`0003_absurd_galactus.sql`, 11 bảng — tổng 33 bảng).
- [x] **Phase 5 (P5-T1 -> P5-T2 & Critic)**: Automation Schema (`0004_flaky_black_tarantula.sql`, 4 bảng — tổng 37 bảng), HMAC-SHA256 webhooks, two-phase DB idempotency, 6 REST API routes, 5 importable n8n workflow JSONs (`n8n/workflows/01` -> `05`), `/automation` UI & Live Browser QA Audit 3 vòng (`docs/qa/`, 21/21 TCs PASS, 8/8 bugs fixed).
- [x] **P6-T1 (Integrations & Publishing Schema)**: Migrations `0005_unknown_lethal_legion.sql` + `0006_light_phalanx.sql` bổ sung **3 bảng PostgreSQL** (tổng **40 bảng**: `platform_integrations`, `publishing_jobs`, `publishing_job_attempts`), cột `media_url` và partial unique index `publishing_jobs_active_unique_idx` chống đăng trùng cấp DB.
- [x] **P6-T2 (Platform Adapters, Security & 6 REST APIs)**: Triển khai các adapter tách biệt minh bạch `MOCK_SANDBOX` vs `LIVE` cho Facebook Page (Meta Graph v21), TikTok Open API v2 (báo rõ `SCRIPT_ONLY` khi chưa có video URL), Website CMS (WordPress/Custom HTTPS REST với DNS-pinned SSRF guard `safeHttpsRequest` & cap 64KB), GA4 & GSC; mã hóa AES-256-GCM credential, chống exfiltration khi đổi Endpoint URL, 6 REST APIs (`integrations`, `integrations/[id]`, `integrations/[id]/health`, `integrations/health`, `publishing/jobs`, `publishing/jobs/[jobId]/retry`).
- [x] **P6-T3 (`/social-accounts`, `/publishing` & Dashboard Metrics)**: Giao diện quản trị Tài khoản MXH (Health KPI, thêm kết nối Sandbox/LIVE, xoay vòng OAuth Token tại chỗ, tạm dừng/kích hoạt, kiểm tra sức khỏe) và Hàng đợi Xuất bản (chỉ cho xuất bản bài `APPROVED`, xác nhận 2 bước khi xuất bản/retry `LIVE`, lịch sử từng lần thử `attempts`, giải phóng khóa treo `> 2 phút`); cập nhật chỉ số Phase 6 lên Dashboard Tổng quan.
- [x] **P6-Critic**: Phản biện độc lập phát hiện 2 Critical, 5 High, 6 Medium, 3 Low -> đã xử lý triệt để toàn bộ 16 mục (C1: khóa retry `mock_sandbox -> live` escalation, ép `confirmLivePublish` cho retry LIVE & kiểm tra tương thích kênh trước khi tạo job; C2: `safeHttpsRequest` phân giải DNS & ghim IP chống DNS rebinding; H1: `MOCK_SANDBOX` không khóa cứng `content_items.status = "published"`, hỗ trợ xuất bản đa kênh cùng phiên bản đã duyệt; H2: không cache job failed 24h trong `idempotency_keys` & sinh key mới theo lần gửi; H3: ẩn hint cho token ngắn & scrub `Basic`/Meta `EAA`/Google `ya29`/exact secrets; H4: sửa lỗi `endpointUrl: null` cho LIVE CMS; H5: lưu `media_url` để retry TikTok LIVE; M1–M6 & L1–L3: stale-lease recovery > 2p, xử lý lỗi giải mã graceful, chuẩn hóa thứ tự lock `content_items -> publishing_jobs` + partial unique index, UI xoay vòng token & hiển thị lịch sử `attempts`).

## Pending Phases
- [ ] **Phase 7 — Lead Generation & CRM**
- [ ] **Phase 8 — Analytics & Growth Optimizer**
- [ ] **Phase 9 — Production Readiness**

## Known Issues & Technical Debt
1. **Vector Embeddings (`pgvector`)**: Hiện tìm kiếm tri thức hoạt động ổn định bằng Vietnamese accent-insensitive lexical ranking; sẽ bổ sung hybrid dense vector embedding (`pgvector`) khi người dùng cấu hình Embedding API Key.
2. **Native Tool Calling cho Gemini & Anthropic**: OpenAI và Mock đã hỗ trợ multi-turn tool calling đầy đủ; Gemini/Anthropic hiện hỗ trợ structured JSON generation.
3. **GA4 & GSC Analytics Data Ingestion**: Kết nối và kiểm tra sức khỏe OAuth cho GA4 & GSC đã sẵn sàng ở Phase 6; phần đồng bộ dữ liệu traffic/conversion và báo cáo tăng trưởng sẽ triển khai ở **Phase 8**.

## Test Results (2026-11-25 — Sau Vòng Phản Biện & Cải Tiến Phase 6)
- `npm run db:generate`: **PASS** (`0005_unknown_lethal_legion.sql` + `0006_light_phalanx.sql`, tổng **40 bảng** PostgreSQL)
- `npm run typecheck`: **PASS** (0 lỗi)
- `npm run lint`: **PASS** (0 lỗi, 0 cảnh báo)
- `npm test`: **PASS** — **11 test files, 91/91 tests passed**
- `npm run build`: **PASS** — **79 routes** built cleanly

## Next Actions
1. Chạy `docker compose up -d --build` (hoặc `docker compose --profile automation up -d --build` nếu chạy kèm n8n) để áp dụng migrations `0005` & `0006` và cập nhật container `web`.
2. Sau khi bạn xác nhận, triển khai **Phase 7 — Lead Generation & CRM**.
