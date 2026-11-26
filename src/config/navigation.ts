export interface NavItemConfig {
  key: string;
  labelKey:
    | "overview"
    | "aiWorkforce"
    | "agentPlayground"
    | "knowledgeBase"
    | "businessProfile"
    | "marketResearch"
    | "trendExplorer"
    | "ideaCenter"
    | "contentStudio"
    | "seoCenter"
    | "contentCalendar"
    | "campaigns"
    | "socialAccounts"
    | "publishing"
    | "leads"
    | "crm"
    | "analytics"
    | "automation"
    | "executionLogs"
    | "settings";
  href: string;
  group: "core" | "aiWorkforce" | "marketing" | "distribution" | "growth" | "system";
  icon:
    | "LayoutDashboard"
    | "Bot"
    | "TerminalSquare"
    | "BookOpen"
    | "Building2"
    | "SearchCheck"
    | "TrendingUp"
    | "Lightbulb"
    | "PenTool"
    | "Globe"
    | "CalendarDays"
    | "Megaphone"
    | "Share2"
    | "Send"
    | "UserPlus"
    | "Kanban"
    | "BarChart3"
    | "Workflow"
    | "ScrollText"
    | "Settings";
  phase: number;
  implemented: boolean;
  description: string;
}

export const DASHBOARD_NAV_ITEMS: readonly NavItemConfig[] = [
  {
    key: "overview",
    labelKey: "overview",
    href: "/",
    group: "core",
    icon: "LayoutDashboard",
    phase: 1,
    implemented: true,
    description: "Bảng điều khiển tổng quan hệ thống, workspace, thành viên và hoạt động bảo mật.",
  },
  {
    key: "ai-workforce",
    labelKey: "aiWorkforce",
    href: "/ai-workforce",
    group: "aiWorkforce",
    icon: "Bot",
    phase: 3,
    implemented: true,
    description: "Quản trị đội ngũ 18 AI Marketing Agent, cấu hình model, System Prompt và ngân sách.",
  },
  {
    key: "agent-playground",
    labelKey: "agentPlayground",
    href: "/agent-playground",
    group: "aiWorkforce",
    icon: "TerminalSquare",
    phase: 2,
    implemented: true,
    description: "Chạy thử Agent trực tiếp, kiểm tra structured output, token usage và so sánh prompt.",
  },
  {
    key: "knowledge-base",
    labelKey: "knowledgeBase",
    href: "/knowledge-base",
    group: "aiWorkforce",
    icon: "BookOpen",
    phase: 3,
    implemented: true,
    description: "Kho tri thức doanh nghiệp, tài liệu nội bộ, FAQ và tìm kiếm ngữ nghĩa.",
  },
  {
    key: "business-profile",
    labelKey: "businessProfile",
    href: "/business-profile",
    group: "aiWorkforce",
    icon: "Building2",
    phase: 3,
    implemented: true,
    description: "Hồ sơ thương hiệu, sản phẩm/dịch vụ, bảng giá, Brand Voice và Customer Persona.",
  },
  {
    key: "market-research",
    labelKey: "marketResearch",
    href: "/market-research",
    group: "marketing",
    icon: "SearchCheck",
    phase: 4,
    implemented: true,
    description: "Nghiên cứu thị trường, đối thủ cạnh tranh và phân tích nhu cầu khách hàng có nguồn dẫn.",
  },
  {
    key: "trend-explorer",
    labelKey: "trendExplorer",
    href: "/trend-explorer",
    group: "marketing",
    icon: "TrendingUp",
    phase: 4,
    implemented: true,
    description: "Theo dõi chủ đề nổi bật mỗi ngày và đánh giá mức độ phù hợp thương hiệu.",
  },
  {
    key: "idea-center",
    labelKey: "ideaCenter",
    href: "/idea-center",
    group: "marketing",
    icon: "Lightbulb",
    phase: 4,
    implemented: true,
    description: "Tạo tối thiểu 10 ý tưởng/ngày, chống trùng lặp, chấm điểm và chọn lọc ý tưởng tốt nhất.",
  },
  {
    key: "content-studio",
    labelKey: "contentStudio",
    href: "/content-studio",
    group: "marketing",
    icon: "PenTool",
    phase: 4,
    implemented: true,
    description: "Sản xuất nội dung đa nền tảng, phản biện AI Critic, Quality Gate 100 điểm và phê duyệt.",
  },
  {
    key: "seo-center",
    labelKey: "seoCenter",
    href: "/seo-center",
    group: "marketing",
    icon: "Globe",
    phase: 4,
    implemented: true,
    description: "Nghiên cứu từ khóa, Topic Cluster, Content Brief và kiểm tra On-page SEO.",
  },
  {
    key: "content-calendar",
    labelKey: "contentCalendar",
    href: "/content-calendar",
    group: "distribution",
    icon: "CalendarDays",
    phase: 4,
    implemented: true,
    description: "Lịch đăng bài đa kênh theo múi giờ Asia/Ho_Chi_Minh và trạng thái phê duyệt.",
  },
  {
    key: "campaigns",
    labelKey: "campaigns",
    href: "/campaigns",
    group: "distribution",
    icon: "Megaphone",
    phase: 4,
    implemented: true,
    description: "Quản lý chiến dịch marketing tích hợp, mục tiêu và liên kết nội dung.",
  },
  {
    key: "social-accounts",
    labelKey: "socialAccounts",
    href: "/social-accounts",
    group: "distribution",
    icon: "Share2",
    phase: 6,
    implemented: true,
    description: "Kết nối OAuth Facebook, TikTok, Website CMS, GA4 & GSC với giám sát sức khỏe kết nối.",
  },
  {
    key: "publishing",
    labelKey: "publishing",
    href: "/publishing",
    group: "distribution",
    icon: "Send",
    phase: 6,
    implemented: true,
    description: "Hàng đợi xuất bản chống đăng trùng, theo dõi external post ID và lịch sử retry.",
  },
  {
    key: "leads",
    labelKey: "leads",
    href: "/leads",
    group: "growth",
    icon: "UserPlus",
    phase: 7,
    implemented: false,
    description: "Tiếp nhận, phân loại và chấm điểm khách hàng tiềm năng theo tiêu chí nghiệp vụ.",
  },
  {
    key: "crm",
    labelKey: "crm",
    href: "/crm",
    group: "growth",
    icon: "Kanban",
    phase: 7,
    implemented: false,
    description: "Quản lý pipeline khách hàng (Kanban & Table) cùng gợi ý tư vấn từ Sales Assistant.",
  },
  {
    key: "analytics",
    labelKey: "analytics",
    href: "/analytics",
    group: "growth",
    icon: "BarChart3",
    phase: 8,
    implemented: false,
    description: "Phân tích hiệu quả kênh, chuyển đổi, chi phí AI và thử nghiệm tăng trưởng.",
  },
  {
    key: "automation",
    labelKey: "automation",
    href: "/automation",
    group: "system",
    icon: "Workflow",
    phase: 5,
    implemented: true,
    description: "Điều phối quy trình n8n tự động hàng ngày, trạng thái workflow run và webhook.",
  },
  {
    key: "execution-logs",
    labelKey: "executionLogs",
    href: "/execution-logs",
    group: "system",
    icon: "ScrollText",
    phase: 1,
    implemented: true,
    description: "Nhật ký kiểm toán bảo mật (Audit Logs) và nhật ký thực thi AI Agent (mở rộng Phase 2).",
  },
  {
    key: "settings",
    labelKey: "settings",
    href: "/settings",
    group: "system",
    icon: "Settings",
    phase: 1,
    implemented: true,
    description: "Cấu hình Workspace, quản lý thành viên RBAC và Service Account cho n8n.",
  },
] as const;

export function getNavItemBySlug(slug: string): NavItemConfig | undefined {
  return DASHBOARD_NAV_ITEMS.find((item) => item.href === `/${slug}`);
}
