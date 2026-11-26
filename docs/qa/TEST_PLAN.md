# Kế hoạch Kiểm thử Thực tế (TEST PLAN) — AI Marketing OS

> **Ngày lập:** 2026-11-25  
> **Môi trường kiểm thử:** `http://localhost:3000` (Docker Compose: Next.js 15.5 + PostgreSQL 16 pgvector + n8n `http://localhost:5678`)  
> **Tài khoản kiểm thử:** `admin@aimarketingos.local` (Vai trò: Chủ sở hữu / Owner — tài khoản dev seed)  
> **Phạm vi:** Toàn bộ các chức năng đã lập trình từ **Phase 1 đến Phase 5** (15 trang Dashboard + Login/Register + 50+ API endpoints + 37 bảng PostgreSQL).

---

## 1. Kiến trúc & Phạm vi kiểm thử

### Các chức năng ĐÃ TRIỂN KHAI (Trong phạm vi kiểm thử trực tiếp)
| Nhóm | Route / Màn hình | Chức năng cốt lõi |
| --- | --- | --- |
| **Auth & Security** | `/login`, `/register`, `/api/health` | Đăng nhập, đăng ký, đăng xuất, bảo vệ route chưa đăng nhập, kiểm tra lỗi nhập sai/trống |
| **Tổng quan & Quản trị** | `/`, `/settings`, `/execution-logs` | Thống kê thực tế từ PostgreSQL, đổi workspace, cấu hình workspace, quản lý thành viên RBAC, Service Account, Audit Logs & AI Execution Logs |
| **AI Workforce & Engine** | `/ai-workforce`, `/agent-playground` | Khởi tạo & quản lý 18 AI Marketing Agent, tìm kiếm/lọc phòng ban, chạy thử Agent (structured output, token/cost), đánh giá kết quả |
| **Tri thức & Thương hiệu** | `/business-profile`, `/knowledge-base` | Hồ sơ thương hiệu, sản phẩm/dịch vụ, persona, đối thủ; quản lý kho tri thức, tạo/sửa/phiên bản/lưu trữ/xóa tài liệu & tìm kiếm ngữ nghĩa tiếng Việt |
| **Sản xuất nội dung & SEO** | `/market-research`, `/trend-explorer`, `/idea-center`, `/content-studio`, `/seo-center`, `/content-calendar`, `/campaigns` | Nghiên cứu thị trường AI, săn & thêm xu hướng (SSRF guard), sinh 10 ý tưởng chống trùng lặp, Content Studio (soạn AI/thủ công, phiên bản v1/v2, xem trước FB/TikTok/Web, Quality Gate 100 điểm + hard-block, AI Revise tối đa 5 vòng, Approval Gate, lên lịch), SEO Keywords & AI Brief, Lịch đăng bài, Chiến dịch |
| **Tự động hóa n8n** | `/automation` | Khởi tạo 5 workflow mặc định, bật/tắt, xoay vòng HMAC Secret (hiển thị 1 lần), tải file JSON import, chạy kiểm thử `workflow-runs`, xem lịch sử chạy & nhật ký Webhook |

### Các chức năng CHƯA TRIỂN KHAI (Nằm ở Phase 6–8 — Ghi nhận riêng, KHÔNG kiểm thử như tính năng hoàn chỉnh)
- `/social-accounts` (Phase 6 — OAuth Facebook, TikTok, Website CMS, GA4, GSC)
- `/publishing` (Phase 6 — Hàng đợi đẩy bài ra nền tảng thật)
- `/leads` & `/crm` (Phase 7 — Lead scoring & CRM Kanban)
- `/analytics` (Phase 8 — Phân tích hiệu quả kênh & Growth Experiments)
- *Kỳ vọng:* Truy cập 5 route này phải hiển thị trang lộ trình trung thực (không lỗi 500, không nút giả).

---

## 2. Phương pháp kiểm thử
1. **Kiểm thử tương tác thực tế bằng Browser Agent**: trực tiếp điều hướng, điền form, bấm nút, kiểm tra modal/tab/dropdown, refresh trang xác minh dữ liệu lưu thật trong PostgreSQL.
2. **Kiểm thử tình huống biên & lỗi**: bỏ trống dữ liệu, nhập sai định dạng (URL SSRF, email sai, bài vi phạm chính sách "cam kết 100%"), dữ liệu trùng lặp, xác minh HTTP status code (`400`, `401`, `403`, `409`) và thông báo lỗi tiếng Việt.
3. **Kiểm tra kỹ thuật**: Console Errors, Failed Network Requests (`4xx`/`5xx` ngoài dự kiến), bảo mật (không lộ secret/API key), persistence sau reload.
4. **Kiểm thử UI/UX Responsive**: 4 độ rộng màn hình bắt buộc:
   - Desktop `1440×900`
   - Laptop `1280×800`
   - Tablet `768×1024`
   - Mobile `390×844`
5. **Vòng lặp Sửa lỗi & Hồi quy**: Mọi lỗi phát hiện đều được phân tích gốc rễ, sửa trực tiếp vào source code, build lại và kiểm thử lại trực tiếp trên trình duyệt + bổ sung test tự động.
