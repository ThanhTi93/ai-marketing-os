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

## Cách 2 — Chạy Dev hỗn hợp (PostgreSQL trong Docker + Next.js hot-reload trên máy)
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
