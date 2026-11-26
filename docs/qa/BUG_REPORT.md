# Báo cáo Lỗi (BUG REPORT) — AI Marketing OS

> Tất cả lỗi dưới đây được phát hiện **trực tiếp bằng Browser Agent trên Google Chrome (`http://localhost:3000`)** trong Vòng kiểm thử 1 & 2.

| Mã lỗi | Mức độ | Phân hệ / URL | Mô tả lỗi & Nguyên nhân gốc rễ | Trạng thái |
| --- | --- | --- | --- | --- |
| **BUG-01** | **High** | `/knowledge-base` | **Xóa tài liệu trả `200 OK` nhưng giao diện vẫn giữ nguyên đến khi F5 cứng.** Nguyên nhân: `KnowledgeBasePanel` chỉ gọi `router.refresh()` mà không giữ/cập nhật state cục bộ `docList`. | **FIXED & VERIFIED (Pass 3 Chrome)** |
| **BUG-02** | **Medium** | `/knowledge-base` (+ cùng lớp lỗi ở `/campaigns`) | **Bộ đếm số tài liệu theo từng Kho tri thức luôn hiện `0` kể cả sau F5.** Nguyên nhân gốc SQL rất tinh vi: subquery tương quan viết bằng `sql\`...\`` trong Drizzle ORM biên dịch tên cột không có prefix bảng (`where "knowledge_base_id" = "id"`), làm biểu thức luôn sai (`0`). Đã phát hiện và vá luôn cùng mẫu lỗi ở `MarketingRepository.listCampaigns`. | **FIXED & VERIFIED (Pass 3 Chrome)** |
| **BUG-03** | **High** | `/settings` | **Thu hồi Service Account trả `200 OK` nhưng hàng vẫn hiện `"Đang hoạt động"` kèm nút `"Thu hồi"` đến khi F5 cứng.** Nguyên nhân: `SettingsWorkspacePanel` đọc trực tiếp prop `serviceAccounts` mà không đồng bộ state cục bộ khi `DELETE` thành công. | **FIXED & VERIFIED (Pass 3 Chrome)** |
| **BUG-04** | **Low** | `/ai-workforce` | **Ô `Max Cost Budget ($)` hiển thị số thực 32-bit thô `0.30000001192092896`.** Nguyên nhân: cột PostgreSQL `real` trả float32 trực tiếp lên UI chưa làm tròn `toFixed(4)`. | **FIXED & VERIFIED (Pass 3 Chrome)** |
| **BUG-05** | **Low** | `/market-research`, `/content-studio` | **`MockAIProvider` cắt chuỗi thô làm lộ tiền tố `{ "prompt": ...` trong tiêu đề/nội dung mẫu.** Nguyên nhân: `buildGuardedPrompts` bọc input trong thẻ `<untrusted_user_input>` nên cần tách đúng thẻ `<untrusted_user_input>` và `JSON.parse()` lấy trường `prompt`. | **FIXED & UNIT-TESTED** *(cần rebuild container `web` lần cuối)* |
| **BUG-06** | **Low** | `/social-accounts`, `/publishing`, `/leads`, `/crm`, `/analytics` | **Trang lộ trình Phase 6–8 vẫn ghi `"Hệ thống đang vận hành ở Phase 1 — Project Foundation"`.** | **FIXED & VERIFIED (Pass 3 Chrome)** |
| **BUG-07** | **Low** | `/automation` (`768px`, `1280px`) | **Badge `"Đang bật"` bị bẻ xuống 2 dòng (`Đang / bật`) trên card có tiêu đề dài.** + Danh sách workflow sắp xếp theo slug (`03, 02, 04, 01, 05`) thay vì `01 → 05`. | **FIXED & VERIFIED (Pass 3 Chrome)** |
| **BUG-08** | **Low** | `/ai-workforce` (`1280px`) | **Lưới 3 cột ở `1280px` làm nút icon nhân bản thứ 4 trên thẻ Agent bị rớt xuống hàng dưới.** | **FIXED & VERIFIED (Pass 3 Chrome)** |

### Ghi nhận nhỏ còn lại (Non-Blocking / Tech Debt nhẹ)
1. Khi chưa đăng nhập ở `/login`, request tự động của trình duyệt tới `/favicon.ico` bị redirect `307` do không có file `public/favicon.ico` tĩnh. Không ảnh hưởng chức năng, 0 lỗi JS console.
2. Một số form input nội bộ còn cảnh báo DevTools Chrome nhẹ về liên kết `htmlFor`/`id` trên thẻ `<label>` (không ảnh hưởng vận hành, có thể chuẩn hóa thêm ở Phase 9 Production Polish).
