"use client";

export interface OfficeSystemModule {
  key: string;
  label: string;
  href: string;
  badge?: string;
}

export interface OfficeRoomPortal {
  roomKey: string;
  title: string;
  shortLabel: string;
  accentClass: string;
  /** 3D world position for the floating clickable room portal badge */
  worldPos: { x: number; y: number; z: number };
  /** 3D camera position & lookAt target when zooming into this room */
  cameraPos: { x: number; y: number; z: number };
  cameraTarget: { x: number; y: number; z: number };
  modules: OfficeSystemModule[];
}

export const OFFICE_ROOM_PORTALS: OfficeRoomPortal[] = [
  {
    roomKey: "Intelligence",
    title: "Phòng Nghiên Cứu & Ý Tưởng",
    shortLabel: "Nghiên cứu & Ý tưởng",
    accentClass: "bg-sky-600 hover:bg-sky-500",
    worldPos: { x: -11.6, y: 3.6, z: -10.6 },
    cameraPos: { x: -11.6, y: 11.2, z: 2.2 },
    cameraTarget: { x: -11.6, y: 0.8, z: -7.5 },
    modules: [
      { key: "idea-center", label: "💡 Trung tâm Ý tưởng", href: "/idea-center" },
      { key: "market-research", label: "🔍 Nghiên cứu Thị trường", href: "/market-research" },
      { key: "trend-explorer", label: "📈 Săn Xu hướng", href: "/trend-explorer" },
    ],
  },
  {
    roomKey: "Strategy",
    title: "Phòng Giám Đốc Chiến Lược",
    shortLabel: "Chiến lược & Tri thức",
    accentClass: "bg-amber-600 hover:bg-amber-500",
    worldPos: { x: 0, y: 3.6, z: -10.6 },
    cameraPos: { x: 0, y: 11.2, z: 2.2 },
    cameraTarget: { x: 0, y: 0.8, z: -7.5 },
    modules: [
      { key: "businesses", label: "🏢 Đa Doanh nghiệp & API Key", href: "/businesses" },
      { key: "business-profile", label: "📋 Hồ sơ Thương hiệu", href: "/business-profile" },
      { key: "knowledge-base", label: "📚 Kho Tri thức", href: "/knowledge-base" },
      { key: "campaigns", label: "📣 Chiến dịch", href: "/campaigns" },
      { key: "settings", label: "⚙️ Cài đặt", href: "/settings" },
    ],
  },
  {
    roomKey: "Content",
    title: "Phòng Nội Dung & SEO",
    shortLabel: "Nội dung & SEO",
    accentClass: "bg-violet-600 hover:bg-violet-500",
    worldPos: { x: 11.6, y: 3.6, z: -10.6 },
    cameraPos: { x: 11.6, y: 11.2, z: 2.2 },
    cameraTarget: { x: 11.6, y: 0.8, z: -7.5 },
    modules: [
      { key: "content-studio", label: "✍️ Content Studio", href: "/content-studio" },
      { key: "seo-center", label: "🌐 Trung tâm SEO", href: "/seo-center" },
      { key: "content-calendar", label: "📅 Lịch Nội dung", href: "/content-calendar" },
    ],
  },
  {
    roomKey: "MediaStudio",
    title: "Phòng Studio Video & Thiết kế",
    shortLabel: "Video & Thiết kế",
    accentClass: "bg-pink-600 hover:bg-pink-500",
    worldPos: { x: -11.6, y: 3.5, z: -1.1 },
    cameraPos: { x: -11.6, y: 10.5, z: 10.2 },
    cameraTarget: { x: -11.6, y: 0.8, z: 1.2 },
    modules: [
      { key: "video-studio", label: "🎬 Video Studio 9:16", href: "/video-studio" },
      { key: "content-studio", label: "🎨 Banner & Ảnh Bài viết", href: "/content-studio" },
    ],
  },
  {
    roomKey: "Conference",
    title: "Phòng Họp Chiến Lược & Auto-Pilot",
    shortLabel: "Phòng Họp & Playground",
    accentClass: "bg-indigo-600 hover:bg-indigo-500",
    worldPos: { x: 0, y: 3.6, z: -1.2 },
    cameraPos: { x: 0, y: 9.8, z: 10.2 },
    cameraTarget: { x: 0, y: 0.9, z: 1.2 },
    modules: [
      { key: "automation", label: "🤖 Auto-Pilot & Workflows", href: "/automation" },
      { key: "agent-playground", label: "🧪 Agent Playground", href: "/agent-playground" },
      { key: "execution-logs", label: "📜 Nhật ký Hệ thống", href: "/execution-logs" },
    ],
  },
  {
    roomKey: "QA",
    title: "Phòng Kiểm Định & Phản Biện",
    shortLabel: "QA & Nhật ký",
    accentClass: "bg-rose-600 hover:bg-rose-500",
    worldPos: { x: 11.6, y: 3.5, z: -1.1 },
    cameraPos: { x: 11.6, y: 10.5, z: 10.2 },
    cameraTarget: { x: 11.6, y: 0.8, z: 1.2 },
    modules: [
      { key: "content-studio", label: "🛡️ Quality Gate & Duyệt bài", href: "/content-studio" },
      { key: "execution-logs", label: "📜 Nhật ký Thực thi AI", href: "/execution-logs" },
    ],
  },
  {
    roomKey: "Channels",
    title: "Phòng Quản Trị Kênh & Xuất Bản",
    shortLabel: "Kênh & Xuất bản",
    accentClass: "bg-emerald-600 hover:bg-emerald-500",
    worldPos: { x: -11.6, y: 3.5, z: 6.4 },
    cameraPos: { x: -11.6, y: 11.2, z: 18.2 },
    cameraTarget: { x: -11.6, y: 0.8, z: 8.8 },
    modules: [
      { key: "publishing", label: "🚀 Xuất bản Đa kênh", href: "/publishing" },
      { key: "social-accounts", label: "🔗 Kênh Kết nối", href: "/social-accounts" },
      { key: "content-calendar", label: "📅 Lịch Đăng bài", href: "/content-calendar" },
    ],
  },
  {
    roomKey: "Analytics",
    title: "Phòng Dữ Liệu & Tăng Trưởng",
    shortLabel: "Analytics & Growth",
    accentClass: "bg-indigo-600 hover:bg-indigo-500",
    worldPos: { x: 0, y: 3.5, z: 6.4 },
    cameraPos: { x: 0, y: 11.2, z: 18.2 },
    cameraTarget: { x: 0, y: 0.8, z: 8.8 },
    modules: [
      { key: "analytics", label: "📈 Phân tích & Báo cáo", href: "/analytics" },
      { key: "automation", label: "⚡ Tự động hóa & n8n", href: "/automation" },
    ],
  },
  {
    roomKey: "CRM",
    title: "Phòng Khách Hàng & CRM",
    shortLabel: "Leads & CRM",
    accentClass: "bg-teal-600 hover:bg-teal-500",
    worldPos: { x: 11.6, y: 3.5, z: 6.4 },
    cameraPos: { x: 11.6, y: 11.2, z: 18.2 },
    cameraTarget: { x: 11.6, y: 0.8, z: 8.8 },
    modules: [
      { key: "leads", label: "🧲 Quản lý Leads", href: "/leads" },
      { key: "crm", label: "🤝 CRM Pipeline", href: "/crm" },
    ],
  },
];

export function getRoomPortalByKey(roomKey: string): OfficeRoomPortal | undefined {
  return OFFICE_ROOM_PORTALS.find((r) => r.roomKey === roomKey);
}

export function findRoomKeyForHref(href: string): string {
  const clean = href.split("?")[0] ?? href;
  const match = OFFICE_ROOM_PORTALS.find((portal) =>
    portal.modules.some((m) => m.href === clean),
  );
  return match?.roomKey ?? "Conference";
}

export function getDefaultModuleForAgent(slug: string): {
  roomKey: string;
  moduleKey: string;
  label: string;
  href: string;
} {
  switch (slug) {
    case "market-researcher":
      return {
        roomKey: "Intelligence",
        moduleKey: "market-research",
        label: "Nghiên cứu Thị trường",
        href: "/market-research",
      };
    case "trend-hunter":
      return {
        roomKey: "Intelligence",
        moduleKey: "trend-explorer",
        label: "Săn Xu hướng",
        href: "/trend-explorer",
      };
    case "idea-generator":
      return {
        roomKey: "Intelligence",
        moduleKey: "idea-center",
        label: "Trung tâm Ý tưởng",
        href: "/idea-center",
      };
    case "marketing-director":
      return {
        roomKey: "Strategy",
        moduleKey: "business-profile",
        label: "Hồ sơ Thương hiệu",
        href: "/business-profile",
      };
    case "seo-specialist":
      return {
        roomKey: "Content",
        moduleKey: "seo-center",
        label: "Trung tâm SEO",
        href: "/seo-center",
      };
    case "video-creator":
    case "thumbnail-designer":
      return {
        roomKey: "MediaStudio",
        moduleKey: "video-studio",
        label: "Video Studio 9:16 (.MP4)",
        href: "/video-studio",
      };
    case "visual-designer":
      return {
        roomKey: "MediaStudio",
        moduleKey: "content-studio",
        label: "Banner & Ảnh Bài viết",
        href: "/content-studio",
      };
    case "content-writer":
    case "copywriter":
      return {
        roomKey: "Content",
        moduleKey: "content-studio",
        label: "Content Studio",
        href: "/content-studio",
      };
    case "content-critic":
    case "quality-assurance":
      return {
        roomKey: "QA",
        moduleKey: "content-studio",
        label: "Quality Gate & Duyệt bài",
        href: "/content-studio",
      };
    case "data-analyst":
    case "growth-optimizer":
      return {
        roomKey: "Analytics",
        moduleKey: "analytics",
        label: "Phân tích & Tăng trưởng",
        href: "/analytics",
      };
    case "facebook-manager":
    case "tiktok-manager":
    case "website-manager":
      return {
        roomKey: "Channels",
        moduleKey: "publishing",
        label: "Xuất bản & Kênh",
        href: "/publishing",
      };
    case "lead-generation":
      return {
        roomKey: "CRM",
        moduleKey: "leads",
        label: "Quản lý Leads",
        href: "/leads",
      };
    case "sales-assistant":
    case "customer-care":
      return {
        roomKey: "CRM",
        moduleKey: "crm",
        label: "CRM Pipeline",
        href: "/crm",
      };
    default:
      return {
        roomKey: "Conference",
        moduleKey: "agent-playground",
        label: "Agent Playground",
        href: "/agent-playground",
      };
  }
}

export interface OfficeSystemStats {
  totalIdeas: number;
  totalDrafts: number;
  scheduledEntries: number;
  totalLeads: number;
  totalDocuments: number;
  totalExecutions: number;
}
