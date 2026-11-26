export interface DefaultWorkflowTemplate {
  slug: string;
  name: string;
  description: string;
  workflowType:
    | "daily_pipeline"
    | "revision_loop"
    | "publisher"
    | "daily_analytics"
    | "error_handler";
  scheduleCron: string;
  timezone: string;
  maxRetries: number;
  templateFile: string;
  stepsSummary: readonly string[];
}

export const DEFAULT_WORKFLOW_TEMPLATES: readonly DefaultWorkflowTemplate[] = [
  {
    slug: "daily-marketing-pipeline",
    name: "01. Quy trình Marketing tự động hàng ngày",
    description:
      "Chạy định kỳ lúc 07:00 mỗi sáng (Asia/Ho_Chi_Minh): nghiên cứu thị trường/xu hướng, sinh 10 ý tưởng chống trùng, viết bài đa kênh, chạy Quality Gate 100 điểm và tạo yêu cầu phê duyệt.",
    workflowType: "daily_pipeline",
    scheduleCron: "0 7 * * *",
    timezone: "Asia/Ho_Chi_Minh",
    maxRetries: 3,
    templateFile: "01-daily-marketing-pipeline.json",
    stepsSummary: [
      "Khởi tạo Workflow Run (Idempotent)",
      "Chạy AI Market Researcher & Trend Hunter",
      "Sinh 10 ý tưởng & chọn lọc top đầu",
      "Sinh nội dung đa kênh & chạy Quality Gate 100 điểm",
      "Cập nhật kết quả về Next.js & gửi yêu cầu phê duyệt",
    ],
  },
  {
    slug: "content-review-revision-loop",
    name: "02. Vòng lặp phản biện & tự chỉnh sửa (tối đa 5 vòng)",
    description:
      "Nhận bài viết đang ở trạng thái REVISE, gọi API /revise theo vòng lặp có chặn trên tối đa 5 chu kỳ; tự động dừng khi PASS, BLOCKED hoặc leo thang NEEDS_MANUAL_REVIEW.",
    workflowType: "revision_loop",
    scheduleCron: "event-driven",
    timezone: "Asia/Ho_Chi_Minh",
    maxRetries: 2,
    templateFile: "02-content-review-revision-loop.json",
    stepsSummary: [
      "Nhận Webhook contentId cần tự chỉnh sửa",
      "Chạy vòng lặp bounded (tối đa 5 chu kỳ)",
      "Gọi POST /contents/{id}/revise",
      "Kiểm tra kết quả PASS / BLOCKED / NEEDS_MANUAL_REVIEW",
      "Ghi nhận báo cáo hoàn tất về workflow_runs",
    ],
  },
  {
    slug: "approved-content-publisher",
    name: "03. Kiểm tra Lịch đăng bài đã phê duyệt",
    description:
      "Chạy mỗi 15 phút (Asia/Ho_Chi_Minh): rà soát các bài viết đã được con người phê duyệt (APPROVED) đến giờ xuất bản và sẵn sàng kết nối cổng Publishing ở Phase 6.",
    workflowType: "publisher",
    scheduleCron: "*/15 * * * *",
    timezone: "Asia/Ho_Chi_Minh",
    maxRetries: 3,
    templateFile: "03-approved-content-publisher.json",
    stepsSummary: [
      "Đọc danh sách Lịch đăng bài (GET /calendar)",
      "Lọc bài đến hạn có trạng thái scheduled & approvedVersion hợp lệ",
      "Ghi nhận trạng thái sẵn sàng xuất bản kèm Idempotency-Key",
      "Cập nhật Workflow Run về Next.js",
    ],
  },
  {
    slug: "daily-analytics-report",
    name: "04. Tổng hợp báo cáo hoạt động cuối ngày",
    description:
      "Chạy lúc 21:00 mỗi ngày (Asia/Ho_Chi_Minh): tổng hợp lượt chạy AI Agent, chi phí token/USD, bài viết chờ duyệt và gửi tóm tắt về hệ thống.",
    workflowType: "daily_analytics",
    scheduleCron: "0 21 * * *",
    timezone: "Asia/Ho_Chi_Minh",
    maxRetries: 3,
    templateFile: "04-daily-analytics-report.json",
    stepsSummary: [
      "Thu thập nhật ký thực thi & chi phí AI (GET /agent-executions)",
      "Thu thập danh sách bài viết & lịch đăng",
      "Tổng hợp báo cáo cuối ngày & ghi vào workflow_runs",
    ],
  },
  {
    slug: "workflow-error-handler",
    name: "05. Xử lý lỗi & Cảnh báo sự cố Workflow n8n",
    description:
      "Error Trigger toàn cục của n8n: tự động bắt mọi lỗi step/timeout, ký HMAC-SHA256 và báo về Next.js Webhook để lưu vết sự cố minh bạch.",
    workflowType: "error_handler",
    scheduleCron: "error-trigger",
    timezone: "Asia/Ho_Chi_Minh",
    maxRetries: 3,
    templateFile: "05-workflow-error-handler.json",
    stepsSummary: [
      "Bắt sự kiện lỗi từ n8n Error Trigger",
      "Ký HMAC-SHA256 (timestamp + deliveryId + body)",
      "Gửi sự kiện workflow.failed về POST /webhooks/n8n",
    ],
  },
] as const;

export function getDefaultWorkflowTemplateBySlug(
  slug: string,
): DefaultWorkflowTemplate | undefined {
  return DEFAULT_WORKFLOW_TEMPLATES.find((w) => w.slug === slug);
}
