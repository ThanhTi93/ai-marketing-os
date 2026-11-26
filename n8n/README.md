# Hướng dẫn cài đặt & Import 5 Workflow n8n cho AI Marketing OS

Tất cả các file trong `n8n/workflows/` đều **không chứa bất kỳ mật khẩu hay token cứng nào**.

## 1. Khởi chạy n8n cùng Docker Compose
```bash
docker compose --profile automation up -d
```
Truy cập giao diện n8n tại: `http://localhost:5678`

## 2. Cấu hình biến môi trường cho n8n
Trong file `.env` ở thư mục gốc (đã được nối sẵn sang container `n8n` trong `docker-compose.yml` kèm `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` và `NODE_FUNCTION_ALLOW_BUILTIN=crypto`), điền 4 biến:
- `AI_MARKETING_OS_BASE_URL`: `http://web:3000` (nếu chạy trong cùng mạng Docker Compose) hoặc URL HTTPS của bạn.
- `AI_MARKETING_OS_WORKSPACE_ID`: ID workspace (lấy tại trang **Tự động hóa (`/automation`)** hoặc **Cài đặt (`/settings`)**).
- `AI_MARKETING_OS_SERVICE_TOKEN`: Token `amos_sk_...` tạo tại **Cài đặt → Service Accounts** (cấp tối thiểu quyền `agents:execute`, `content:read`, `content:write`, `content:review`, `publishing:read`, `workflows:read`, `workflows:write`).
- `AI_MARKETING_OS_WEBHOOK_SECRET`: HMAC Secret `amos_whsec_...` tạo tại trang **Tự động hóa (`/automation`) → Xoay vòng Webhook Secret**.

## 3. Danh sách 5 Workflow JSON import sẵn
1. `01-daily-marketing-pipeline.json` — Chạy 07:00 hàng ngày (`Asia/Ho_Chi_Minh`).
2. `02-content-review-revision-loop.json` — Vòng lặp tự chỉnh sửa nội dung (tối đa 5 vòng).
3. `03-approved-content-publisher.json` — Rà soát lịch đăng bài đã phê duyệt mỗi 15 phút.
4. `04-daily-analytics-report.json` — Tổng hợp chi phí AI & hoạt động lúc 21:00 mỗi ngày.
5. `05-workflow-error-handler.json` — Error Trigger toàn cục ký HMAC-SHA256 báo lỗi về Next.js.
