# Chuẩn Tích Hợp Website Tự Code (Custom Website CMS API v1)

Tài liệu này dành cho khách hàng tự xây dựng website bằng **Next.js, Node.js, Laravel, Python...** muốn kết nối với **AI Marketing OS** để AI đọc cấu trúc web, viết bài chuẩn SEO và tự động đăng bài lên website chỉ trong **5 phút**.

---

## 1. Giao thức kết nối

AI Marketing OS kết nối tới **1 HTTPS Endpoint duy nhất** trên website của bạn (ví dụ: `https://tenmien.com/api/cms/posts`), xác thực bằng **Bearer Token**:

```http
Authorization: Bearer <CMS_API_TOKEN>
```

### A. Kiểm tra sức khỏe (`GET /api/cms/posts`)
- **Mục đích:** AI Marketing OS kiểm tra kết nối trước khi lưu hoặc xuất bản.
- **Phản hồi mong đợi (`200 OK`):**
```json
{
  "ok": true,
  "status": "healthy"
}
```

### B. Đồng bộ toàn bộ bảng dữ liệu công khai 1 lần (`GET /api/cms/posts?sync=1`)
- **Mục đích:** Chỉ với **1 lần liên kết duy nhất**, AI Marketing OS kéo toàn bộ dữ liệu sản phẩm/khóa học/dự án/mentor/blog... vào **Kho Tri thức** (loại trừ hoàn toàn `accounts`, `sessions`, `payments`, `leads` nhạy cảm).
- **Phản hồi mong đợi (`200 OK`):**
```json
{
  "ok": true,
  "siteName": "daykemit.edu.vn",
  "collections": {
    "courses": [{ "id": "...", "title": "...", "description": "..." }],
    "blog_posts": [{ "id": "...", "title": "...", "slug": "..." }],
    "mentors": [...],
    "projects": [...]
  }
}
```

### C. Nhận bài viết mới (`POST /api/cms/posts`)
- **Payload AI Marketing OS gửi sang:**
```json
{
  "title": "Tiêu đề bài viết",
  "content": "Nội dung bài viết đầy đủ",
  "slug": "tieu-de-bai-viet",
  "status": "publish",
  "meta": {
    "metaTitle": "Meta Title SEO",
    "metaDescription": "Meta Description 130-160 ký tự",
    "focusKeyword": "từ khóa chính",
    "visualBrief": {
      "imageUrl": "https://..."
    }
  }
}
```
- **Phản hồi bắt buộc (`200` hoặc `201`):**
```json
{
  "id": "post_12345",
  "url": "https://tenmien.com/blog/tieu-de-bai-viet"
}
```
> Trường `id` là bắt buộc; `url` giúp AI Marketing OS lưu lại link bài viết thật sau khi xuất bản.

### D. Thêm mới & Cập nhật 8 bảng công khai (`POST` & `PATCH /api/cms/posts`)
- **8 bảng được phép (`ALLOWED_CMS_COLLECTIONS`):** `blog_posts`, `courses`, `course_offers`, `mentors`, `projects`, `reviews`, `technologies`, `banners`.
- **Bảo mật bắt buộc:** Chặn hoàn toàn `accounts`, `sessions`, `payments`, `leads`; không hỗ trợ `DELETE`; mọi thao tác ghi từ AI Marketing OS phải đi qua **Human Approval Gate** (`actor.type === "user"`).
- **Thêm mới bản ghi (`POST /api/cms/posts`):**
```json
{
  "collection": "courses",
  "data": {
    "title": "Khóa học AI Automation",
    "slug": "ai-automation",
    "status": "published"
  }
}
```
- **Cập nhật bản ghi (`PATCH /api/cms/posts`):** Cần truyền `id` hoặc `slug` để định danh bản ghi cần sửa:
```json
{
  "collection": "courses",
  "id": 12,
  "data": {
    "title": "Khóa học AI Automation (Cập nhật)",
    "price": 3500000
  }
}
```

---

## 2. File mẫu chuẩn cho Next.js App Router (`src/app/api/cms/posts/route.ts`)

```ts
import crypto from "crypto";
import { NextResponse } from "next/server";

function isAuthorized(req: Request): boolean {
  const expected = process.env.CMS_API_TOKEN?.trim();
  if (!expected) return false;
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || token.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ ok: true, status: "healthy" });
}

export async function POST(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as {
    title?: string;
    content?: string;
    slug?: string;
    status?: string;
    meta?: Record<string, unknown>;
  };

  if (!body.title?.trim() || !body.content?.trim()) {
    return NextResponse.json(
      { error: "Missing title or content" },
      { status: 400 },
    );
  }

  const slug =
    body.slug?.trim() ||
    body.title
      .toLowerCase()
      .replace(/đ/g, "d")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

  // TODO: Lưu bài viết (title, content, slug, meta) vào Database của website bạn
  const postId = crypto.randomUUID();
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://tenmien.com").replace(/\/+$/, "");

  return NextResponse.json(
    { id: postId, url: `${siteUrl}/blog/${slug}` },
    { status: 201 },
  );
}
```

---

## 3. Xuất `/sitemap.xml` để AI tránh viết trùng
Website nên có `/sitemap.xml` liệt kê các trang & bài viết hiện có. Khi kết nối xong trong **QL Doanh nghiệp → Website CMS**, AI sẽ tự đọc `sitemap.xml` để lên kế hoạch bài viết mới và chèn Internal Link.
