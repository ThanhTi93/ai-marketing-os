# Danh sách Test Case & Kết quả Kiểm thử Thực tế (TEST CASES) — AI Marketing OS

> **Cập nhật sau 3 vòng kiểm thử trực tiếp trên Google Chrome (`http://localhost:3000`):**
> - **Tổng số Test Case:** `21`
> - **PASS:** `21 / 21` (100% — sau khi vá và kiểm thử hồi quy Vòng 3)
> - **FAIL:** `0`
> - **BLOCKED:** `0`

| ID | Phân hệ | Kịch bản kiểm thử | Kết quả Vòng 1–2 | Kết quả Vòng 3 (Hồi quy) | Ghi chú thực tế |
| --- | --- | --- | --- | --- | --- |
| TC-01 | Auth | Truy cập `/` khi chưa đăng nhập → chuyển hướng `/login` | PASS | PASS | Chuyển hướng sạch, không lộ dữ liệu workspace |
| TC-02 | Auth | Đăng nhập sai mật khẩu / bỏ trống | PASS | **PASS** | Đã Việt hóa thông báo lỗi (`"Email hoặc mật khẩu không chính xác."`) |
| TC-03 | Auth | Đăng nhập đúng `admin@aimarketingos.local` → vào `/` | PASS | PASS | Tạo Better Auth DB session & cookie workspace thành công |
| TC-04 | Overview | Kiểm tra 6 thẻ thống kê PostgreSQL, Audit Logs, Light/Dark mode | PASS | PASS | Số liệu thật khớp DB, chuyển giao diện sáng/tối mượt |
| TC-05 | AI Workforce | Xem 19 AI Agents (18 mặc định + Demo), lọc phòng ban, tìm kiếm, cấu hình | PASS | **PASS** | Đã vá `BUG-04` (`0.3` sạch) và `BUG-08` (layout 2 cột ở `1280px` không rớt nút) |
| TC-06 | Playground | Chạy `AI Content Writer` → JSON có cấu trúc + token/cost; kiểm tra bỏ trống prompt | PASS | PASS | `669` tokens, `$0.000000`, `1 ms`; prompt rỗng trả `INPUT_VALIDATION_FAILED` |
| TC-07 | Business Profile | Xem brand form, thêm `[QA] Gói Kiểm Thử`, F5 kiểm tra lưu DB, xóa | PASS | PASS | Lưu & xóa PostgreSQL khớp, đã thêm `aria-label` nút xóa |
| TC-08 | Knowledge Base | Tạo tài liệu `[QA]`, F5 kiểm tra, tìm không dấu `"cham soc khach hang"`, sửa v2, xóa | FAIL (`BUG-01`, `BUG-02`) | **PASS** | Đã vá & xác minh trực tiếp trên Chrome: bộ đếm theo kho hiện đúng `1`, xóa mất ngay không cần F5 |
| TC-09 | Market Research | Chạy AI Market Researcher, F5 xác minh lưu DB | PASS (`BUG-05`) | **PASS** | Báo cáo lưu DB đầy đủ; đã vá root cause `BUG-05` (`<untrusted_user_input>`) + bổ sung unit test với `buildGuardedPrompts` |
| TC-10 | Trend Explorer | Chặn SSRF `http://127.0.0.1:5432/admin` (`400`), thêm xu hướng hợp lệ, đổi trạng thái, F5 | PASS | PASS | Chặn SSRF đúng chuẩn, lưu & cập nhật trạng thái bền vững |
| TC-11 | Idea Center | Sinh 3 ý tưởng chấm điểm (`91/88/86`), bấm `"Viết bài trong Studio"` | PASS | PASS | Điều hướng thẳng sang `/content-studio?selected=...` |
| TC-12 | Content Studio (Hard-Block) | Bài chứa `"cam kết 100%"` + `"Top 1 Google"` → Quality Gate | PASS | PASS | Bị chặn cứng `BLOCKED` (`CRITICAL`), nút `Phê duyệt v1` bị vô hiệu hóa |
| TC-13 | Content Studio (E2E) | Tạo bài chuẩn → sửa `v2` → Preview FB/TikTok/Web → Quality Gate `PASS (87đ)` → Phê duyệt → Lên lịch | PASS | PASS | Luồng cốt lõi từ đầu đến cuối thông suốt, sidebar tự cập nhật `Đã lên lịch` |
| TC-14 | SEO Center | Chặn SSRF `//169.254.169.254/latest` (`400`), thêm từ khóa, tạo AI SEO Brief, xóa | PASS | PASS | Đếm ký tự Meta (`62` / `141`), xóa cập nhật ngay |
| TC-15 | Content Calendar | Xem lịch đăng đúng múi giờ `Asia/Ho_Chi_Minh`, bấm `"Hủy lịch"`, F5 xác minh | PASS | PASS | Chuyển `cancelled` ngay và bền vững sau reload |
| TC-16 | Campaigns | Tạo chiến dịch đa kênh (`facebook`, `website`), F5 xác minh | PASS | PASS | Lưu bền vững; đã sửa query `contentCount` dùng `groupBy` + thêm `aria-pressed` |
| TC-17 | Automation | 5 workflow n8n, bật/tắt, tải JSON template (`200`, 0 secret), chạy kiểm thử `workflow-runs` | PASS (`BUG-07`) | **PASS** | Đã vá & xác minh trực tiếp: thứ tự `01 → 05`, badge `"Đang bật"` nằm gọn 1 dòng ở `768px` & `1280px` |
| TC-18 | Settings & Logs | Tạo & thu hồi Service Account `[QA]`, kiểm tra Execution & Audit Logs | FAIL (`BUG-03`) | **PASS** | Đã vá & xác minh trực tiếp: thu hồi chuyển ngay `"Đã thu hồi"` không cần F5 |
| TC-19 | Phase 6–8 Routes | Truy cập `/social-accounts`, `/publishing`, `/leads`, `/crm`, `/analytics` | PASS (`BUG-06`) | **PASS** | Đã vá & xác minh copy `"Phase 5 — n8n Automation"`, 0 lỗi 500/console |
| TC-20 | Responsive UI/UX | Kiểm tra 4 khung hình `1440px`, `1280px`, `768px`, `390px` + menu mobile | PASS (`BUG-07`, `BUG-08`) | **PASS** | 0 tràn ngang, menu mobile đóng/mở mượt, 2 lỗi wrap badge/button đã xác minh hết |
| TC-21 | Auth Logout | Đăng xuất → chuyển `/login`, truy cập lại `/` bị chặn về `/login` | PASS | PASS | Hủy session sạch, 0 lỗi console |
