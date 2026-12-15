# Project Progress — AI Marketing OS

> **Last Updated**: 2026-11-27
> **Current Phase**: **Phase 8 + Tiered Knowledge & Learning Architecture v2 (DONE — Quality Gate Passed)**
> **Next Phase**: **Phase 9 — Production Readiness** (Chờ xác nhận).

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
- [x] **P7-T1 (Lead Capture, Scoring & CRM Schema)**: Migration `0007_clever_nehzno.sql` bổ sung **5 bảng PostgreSQL** (tổng **45 bảng**: `leads`, `lead_activities`, `lead_status_history`, `conversations`, `conversation_messages`) và đã áp dụng trực tiếp lên Supabase; triển khai chuẩn hóa SĐT Việt Nam (`+84`/`84` -> `0xxx`) & email chống trùng lặp trong workspace, chấm điểm BANT kết hợp AI `lead-generation` (`crm_guidance_v1`), kiểm tra chống IDOR cho `campaignId` và `assignedToUserId`.
- [x] **P7-T2 (Sales Assistant, Customer Care Drafts, Human Handoff & `/leads`, `/crm` UI)**: Triển khai 7 REST APIs (`/leads`, `/leads/[leadId]`, `/qualify`, `/activities`, `/conversations`, `/suggest-reply`, `/messages`); mọi gợi ý từ `sales-assistant` và `customer-care` lưu nghiêm ngặt ở trạng thái `agent_draft` + `pending_review` (không bao giờ tự gửi tin nhắn thật), bắt buộc phiên người dùng để phê duyệt/ghi nhận gửi thủ công/xóa lead/xác nhận bàn giao; phát hiện bàn giao con người tự động cho cơ hội >= 100 triệu VND hoặc từ khóa khiếu nại/hoàn tiền/pháp lý/enterprise; hoàn thiện giao diện `/leads`, `/crm` (Kanban 7 giai đoạn & Bảng) và cập nhật chỉ số CRM lên Dashboard Tổng quan.
- [x] **Local Dev Without Docker**: Hỗ trợ chạy hoàn toàn trên local Node.js + PostgreSQL Cloud (Supabase Session Pooler SSL) + `npm run n8n:local` (không cần bật Docker Desktop).
- [x] **URL Auto-Analyzer (`/business-profile`) & Channel AI Growth Planner (`/social-accounts`)**: Quét an toàn đường dẫn Website / Facebook Page / TikTok (DNS-pinned SSRF guard, tương thích Node.js 22 `lookup({ all: true })`); khi tích hợp Website / Facebook Page / TikTok tại `/social-accounts`, AI tự động quét kênh, nạp Kho Tri Thức, lập kế hoạch phát triển 30 ngày (`recommendedActions`, `keyPoints`), tự sinh 5 ý tưởng (`/idea-center`) & 2 thử nghiệm tăng trưởng (`/analytics`) và lưu trực tiếp trên thẻ kênh.
- [x] **Phase 8 (`P8-T1` — Analytics, Growth Optimizer & 1-Click Auto-Pilot)**: Migration `0008_pink_timeslip.sql` bổ sung **4 bảng PostgreSQL** (tổng **49 bảng**: `daily_metrics`, `conversion_events`, `marketing_reports`, `growth_experiments`) đã áp dụng lên Supabase; triển khai 6 REST APIs (`/analytics/overview`, `/analytics/metrics`, `/analytics/reports`, `/analytics/experiments`, `/analytics/experiments/[experimentId]`, `/automation/daily-cycle`), giao diện `/analytics` (KPI đa kênh, chi phí AI, báo cáo `AI Data Analyst` / `AI Growth Optimizer`, quản lý thử nghiệm tăng trưởng) và **Auto-Pilot 1 chạm** trên `/automation` (đồng bộ Website -> Nghiên cứu -> Ý tưởng -> Viết bài + Quality Gate 100đ chờ duyệt -> Báo cáo tăng trưởng).
- [x] **Tiered Knowledge & Learning Architecture v2 (Red-Team Remediation)**: Migration `0009_conscious_eternity.sql` bổ sung 11 cột phân tầng tri thức, tin cậy, chống trùng lặp và tự hết hạn TTL (`scope`, `target_department`, `target_agent_id`, `trust_tier`, `confidence_score`, `source_key`, `content_hash`, `created_by_agent_id`, `useful_retrieval_count`, `last_retrieved_at`, `expires_at`) + 3 composite indexes trên `knowledge_documents` (áp dụng trực tiếp lên Supabase); triển khai Smart Deduplicating Upsert (`upsertKnowledgeDocument` hỗ trợ cả `user` và `service` n8n), SQL pre-filtering ưu tiên `official` -> `curated` -> `web_unverified`, Contextual Heading Chunking + Vietnamese stop-word filtering, Bounded TTL Cache (`cache.ts`), Role-Scoped Learning Memory tách phản hồi tích cực / lỗi cần tránh & loại bỏ vòng lặp Model Collapse, và khóa chống chạy đè `activeWorkspaceCycles` trong Auto-Pilot.
- [x] **Pro VIP Agents Upgrade (Gói 1 + 2 + 3)**:
  - **Gói 1**: Nâng cấp `GeminiProvider` hỗ trợ **Native Function Calling (Multi-turn Tool Calling)** đầy đủ; bổ sung **5 Specialist Tools** mới trong `ToolRegistry` (`web_news_search`, `website_sitemap_reader`, `recent_content_reader`, `crm_lead_lookup`, `gsc_analytics_reader`); nâng `maxOutputTokens = 4096` & cấp tool chuyên môn cho 18 Agents trên Supabase; bật **Auto-Revise Loop (tối đa 2 vòng)** trong Auto-Pilot khi Quality Gate trả `REVISE`.
  - **Gói 2**: Triển khai **Website Sitemap Crawler** (`sitemap.xml` / `sitemapindex` + fallback link nội bộ, quét sâu tối đa 5 trang/lượt) và **Google Search Console (GSC) Live Reader** (`gsc-reader.ts`, tự tính từ khóa Quick-Win top 4–15, fallback minh bạch sang `seo_keywords`).
  - **Gói 3**: Migration `0010_gray_penance.sql` bổ sung cột `embedding` trên `knowledge_chunks` (áp dụng lên Supabase); triển khai **Gemini Embedding (`text-embedding-004`) + Hybrid Search (Lexical 55% + Cosine Vector 45%)** và **Few-Shot Brand Voice Learning** từ các bài đã được con người duyệt (`approved`/`published`).

## Pending Phases
- [ ] **Phase 9 — Production Readiness**

## Known Issues & Technical Debt
1. **Vector Embeddings (`pgvector`)**: Hiện tìm kiếm tri thức hoạt động ổn định bằng Vietnamese accent-insensitive lexical ranking; sẽ bổ sung hybrid dense vector embedding (`pgvector`) khi người dùng cấu hình Embedding API Key.
2. **Native Tool Calling cho Gemini & Anthropic**: OpenAI và Mock đã hỗ trợ multi-turn tool calling đầy đủ; Gemini/Anthropic hiện hỗ trợ structured JSON generation.
3. **GA4 & GSC Analytics Data Ingestion**: Kết nối và kiểm tra sức khỏe OAuth cho GA4 & GSC đã sẵn sàng ở Phase 6; phần đồng bộ dữ liệu traffic/conversion và báo cáo tăng trưởng sẽ triển khai ở **Phase 8**.

## Test Results (2026-11-27 — Sau Nâng Cấp Pro VIP Agents Gói 1 + 2 + 3)
- `npm run db:generate` + `npm run db:migrate`: **PASS** (`0009_conscious_eternity.sql` + `0010_gray_penance.sql`, áp dụng trực tiếp lên Supabase)
- `npm run typecheck`: **PASS** (0 lỗi)
- `npm run lint`: **PASS** (0 lỗi, 0 cảnh báo)
- `npm test`: **PASS** — **19 test files, 123/123 tests passed**
- `npm run build`: **PASS** (production build sạch)

## Next Actions
1. Kiểm tra trực tiếp `/leads`, `/crm` và Dashboard Tổng quan trên `http://localhost:3000`.
2. Sau khi bạn xác nhận, triển khai **Phase 8 — Analytics & Growth Optimizer**.

## 2026-12-09 — Rà soát luồng Ra lệnh Giám đốc cho Website
- Đã đối chiếu giao diện, API và command runner. Website nạp Sitemap, GSC 28 ngày nếu có dữ liệu, và Web News trước khi phân công. Chế độ ý tưởng có tối đa 3 chuyên gia. Chế độ bản nháp có tối đa 4 chuyên gia và có bước QA khi lưu được bản nháp.
- Phát hiện chế độ bản nháp có thể dùng chuyên gia viết chung và bỏ qua Idea Generator. Kết quả GSC có thể lấy từ dữ liệu SEO lưu trong workspace. Chưa chạy AI/CMS trực tiếp.
- Kiểm tra: typecheck và lint thành công, 10/10 test Director Command thành công. Production build thử hai lần bị EPERM khi Webpack tạo thư mục trong `.next/server/app`. Quality Gate: NEEDS_REVIEW.

## 2026-12-09 — Nâng cấp Ra lệnh Giám đốc cho Website
- Bắt buộc SEO Specialist và Website Manager cho bản nháp Website. Writer nhận SEO Brief đã kiểm tra cấu trúc. Chuyên gia nghiên cứu và Idea Generator có thể được thêm theo lệnh và số lượt cho phép. Luồng Website kiểm tra quyền ghi nội dung khi bắt đầu hoặc tiếp tục.
- Hiển thị trạng thái Sitemap, GSC trực tiếp hoặc từ khóa lưu trong workspace, và Tin web trên kết quả, lịch sử và checkpoint. Hiển thị số ý tưởng thực lưu, trạng thái QA và lý do khi chưa tạo được bản nháp.
- Xác minh typecheck, lint và toàn bộ 182/182 test thành công. Production build vẫn bị EPERM khi Webpack tạo thư mục trong .next sau khi thử lại. Chưa kiểm thử với AI, GSC hoặc CMS thật. Quality Gate: NEEDS_REVIEW.

## 2026-12-09 — Sửa lỗi route lệnh Giám đốc
- Bỏ export hàm điều phối ngoài hợp đồng Route Handler của Next.js. Test import trực tiếp từ module command-runner.
- Typecheck, lint và 182/182 test đạt. Đã chuyển thư mục đầu ra cũ sang thư mục tạm và thử lại. Webpack vẫn gặp EPERM khi tạo thư mục trong đầu ra mới. Build Turbopack thử nghiệm không kết nối được tiến trình con xử lý CSS. Dev server báo Ready, nhưng môi trường từ chối kết nối loopback (EACCES), nên chưa xác nhận lỗi cụ thể trên giao diện. Quality Gate: NEEDS_REVIEW.

## 2026-12-09 — Tiếp tục lệnh Giám đốc khi AI hoạt động lại
- Khi Văn phòng AI đang mở, giao diện kiểm tra trạng thái AI của checkpoint mỗi 4 giây và tự gửi yêu cầu tiếp tục phiên của người tạo sau khi AI hoạt động lại. Nút tiếp tục thủ công vẫn khả dụng.
- API nhận checkpoint bằng cập nhật có điều kiện theo workspace, phiên, trạng thái và thời điểm chỉnh sửa để tránh chạy trùng. Giao diện xử lý phiên tạm dừng ở bước Giám đốc khi chưa có kế hoạch.
- Typecheck, lint và 185/185 test đạt, gồm ba ca hồi quy cho checkpoint. Production build thử lại vẫn gặp EPERM khi tạo thư mục dưới .next. Chưa xác minh luồng trên trình duyệt với model thật. Quality Gate: NEEDS_REVIEW.

## 2026-12-09 — Đối chiếu quy trình Website hiện tại
- Rà soát giao diện, dữ liệu nguồn, điều phối hai chế độ, lưu kết quả, QA, checkpoint và phục hồi AI. Website auto-draft yêu cầu SEO Brief hợp lệ trước khi Website Manager chạy. Kiểm tra trùng trong cùng lượt, đánh dấu ý tưởng đã có trong workspace.
- Chạy lại 26/26 test điều phối, checkpoint và Quality Gate đạt. Phạm vi rà soát mã và test, chưa chạy AI/GSC/CMS thật. Lần build gần nhất vẫn gặp EPERM tại .next.
