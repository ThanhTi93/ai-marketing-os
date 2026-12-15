# AI Marketing OS

Hệ thống quản trị đội ngũ AI Marketing Agent theo kiến trúc **Modular Monolith** (Next.js App Router + TypeScript Strict + PostgreSQL/Drizzle ORM + Better Auth + n8n).

## Tài liệu kỹ thuật
- [PRD](docs/PRD.md) | [Architecture](docs/ARCHITECTURE.md) | [Database](docs/DATABASE.md) | [API](docs/API.md)
- [Security](docs/SECURITY.md) | [AI Agents](docs/AGENTS.md) | [Workflows](docs/WORKFLOWS.md) | [Testing](docs/TESTING.md)
- [Roadmap](docs/ROADMAP.md) | [Decisions (ADRs)](docs/DECISIONS.md) | [Progress](docs/PROGRESS.md)

## Cách 1 — Chạy toàn bộ bằng Docker (Khuyến nghị để dùng/test nhanh)

### 1. Tạo file `.env`
```bash
cp .env.example .env
```

### 2. Khởi chạy PostgreSQL + tự động chạy Migration + Web App
```bash
docker compose up -d --build
```
*(Nếu muốn chạy kèm **n8n** ở cổng `5678`: `docker compose --profile automation up -d --build`)*

### 3. (Tùy chọn) Seed tài khoản quản trị mẫu
```bash
docker compose run --rm migrate npm run db:seed
```
- Mở trình duyệt: http://localhost:3000
- Tài khoản dev mặc định (nếu đã chạy seed): `admin@aimarketingos.local` / `ChangeMe123!@#`
- Hoặc tạo mới tài khoản trực tiếp tại http://localhost:3000/register
- Xem log: `docker compose logs -f web`
- Dừng hệ thống: `docker compose down`

---

## Cách 2 — Chạy Local không cần Docker (Nhẹ máy — Next.js Local + PostgreSQL Cloud Neon/Supabase)
Phù hợp khi phát triển hằng ngày để máy mát, không cần bật Docker Desktop:
1. Tạo database miễn phí trên **Neon** (`neon.tech`) hoặc **Supabase** (`supabase.com`) và lấy chuỗi kết nối PostgreSQL (`sslmode=require`).
2. Tạo file `.env` từ `.env.example`, cập nhật `DATABASE_URL`, `BETTER_AUTH_SECRET` (>= 32 ký tự) và `ENCRYPTION_MASTER_KEY` (64 ký tự hex).
3. Cài đặt và khởi chạy:
```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```
4. Mở trình duyệt: http://localhost:3000 (tài khoản dev mặc định: `admin@aimarketingos.local` / `ChangeMe123!@#`).

> **Lưu ý về n8n khi chạy local:**
> - **Khuyên dùng (miễn phí, không cần Docker, không cần tunnel):** chạy `npm run n8n:local` (tự nạp biến từ `.env`, bật `NODE_FUNCTION_ALLOW_BUILTIN=crypto`, dùng `n8n` global nếu đã cài `npm install -g n8n` hoặc tự fallback `npx n8n`). Mở n8n tại http://localhost:5678.
> - Nếu dùng **n8n Cloud** (`n8n.io`), cần mở tunnel tạm thời (`cloudflared tunnel --url http://localhost:3000` hoặc `ngrok http 3000`) và trỏ `AI_MARKETING_OS_BASE_URL` vào URL tunnel đó. Khi lên production có domain thật thì nối trực tiếp không cần tunnel.

---

## Cách 3 — Chạy Dev hỗn hợp (PostgreSQL trong Docker + Next.js hot-reload trên máy)
```bash
cp .env.example .env
docker compose up -d postgres
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

## Kiểm thử & Kiểm tra chất lượng
```bash
npm run typecheck
npm run lint
npm test
npm run build
```
# ai-marketing-os
