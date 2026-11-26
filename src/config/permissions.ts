export const PERMISSIONS = [
  "*",
  "workspace:read",
  "workspace:manage",
  "workspace:delete",
  "members:read",
  "members:manage",
  "service_accounts:manage",
  "audit:read",
  "agents:read",
  "agents:manage",
  "agents:execute",
  "knowledge:read",
  "knowledge:manage",
  "content:read",
  "content:write",
  "content:review",
  "content:approve",
  "publishing:read",
  "publishing:execute",
  "integrations:manage",
  "leads:read",
  "leads:manage",
  "analytics:read",
  "workflows:read",
  "workflows:write",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type SystemRoleSlug = "owner" | "admin" | "editor" | "reviewer" | "viewer";

export const ROLE_HIERARCHY_RANK: Record<SystemRoleSlug, number> = {
  owner: 50,
  admin: 40,
  editor: 30,
  reviewer: 20,
  viewer: 10,
};

export interface SystemRoleDefinition {
  slug: SystemRoleSlug;
  name: string;
  description: string;
  permissions: readonly Permission[];
}

export const SYSTEM_ROLE_DEFINITIONS: readonly SystemRoleDefinition[] = [
  {
    slug: "owner",
    name: "Chủ sở hữu",
    description:
      "Toàn quyền quản trị workspace, thành viên, bảo mật và cấu hình hệ thống.",
    permissions: ["*"],
  },
  {
    slug: "admin",
    name: "Quản trị Marketing",
    description:
      "Quản lý AI Agent, kho tri thức, nội dung, phê duyệt, tích hợp và CRM.",
    permissions: [
      "workspace:read",
      "workspace:manage",
      "members:read",
      "members:manage",
      "service_accounts:manage",
      "audit:read",
      "agents:read",
      "agents:manage",
      "agents:execute",
      "knowledge:read",
      "knowledge:manage",
      "content:read",
      "content:write",
      "content:review",
      "content:approve",
      "publishing:read",
      "publishing:execute",
      "integrations:manage",
      "leads:read",
      "leads:manage",
      "analytics:read",
      "workflows:read",
      "workflows:write",
    ],
  },
  {
    slug: "editor",
    name: "Biên tập viên",
    description:
      "Nghiên cứu, sáng tạo ý tưởng, viết nội dung, tối ưu SEO và chạy thử Agent.",
    permissions: [
      "workspace:read",
      "members:read",
      "agents:read",
      "agents:execute",
      "knowledge:read",
      "knowledge:manage",
      "content:read",
      "content:write",
      "publishing:read",
      "leads:read",
      "leads:manage",
      "analytics:read",
      "workflows:read",
    ],
  },
  {
    slug: "reviewer",
    name: "Kiểm duyệt viên",
    description: "Đánh giá chất lượng nội dung, phản biện và phê duyệt xuất bản.",
    permissions: [
      "workspace:read",
      "members:read",
      "agents:read",
      "knowledge:read",
      "content:read",
      "content:review",
      "content:approve",
      "publishing:read",
      "analytics:read",
      "audit:read",
    ],
  },
  {
    slug: "viewer",
    name: "Người xem",
    description: "Chỉ xem báo cáo, bảng điều khiển, lịch đăng bài và nhật ký.",
    permissions: [
      "workspace:read",
      "agents:read",
      "knowledge:read",
      "content:read",
      "publishing:read",
      "leads:read",
      "analytics:read",
      "workflows:read",
    ],
  },
] as const;

export const ALLOWED_SERVICE_SCOPES: readonly Permission[] = [
  "workspace:read",
  "audit:read",
  "agents:read",
  "agents:execute",
  "knowledge:read",
  "content:read",
  "content:write",
  "content:review",
  "publishing:read",
  "publishing:execute",
  "leads:read",
  "leads:manage",
  "analytics:read",
  "workflows:read",
  "workflows:write",
] as const;

// Strictly excludes privileged admin/destructive scopes ('*', 'workspace:delete', 'members:manage', 'agents:manage', etc.)
export const ALLOWED_AGENT_PERMISSIONS: readonly Permission[] = [
  "workspace:read",
  "agents:read",
  "agents:execute",
  "knowledge:read",
  "content:read",
  "content:write",
  "content:review",
  "publishing:read",
  "leads:read",
  "leads:manage",
  "analytics:read",
  "workflows:read",
] as const;

export function hasPermission(
  granted: readonly string[],
  required: Permission,
): boolean {
  if (granted.includes("*")) {
    return true;
  }
  return granted.includes(required);
}

/**
 * Enforces vertical privilege hierarchy:
 * - Only an `owner` can assign or remove `owner` or `admin`.
 * - An `admin` can only assign or remove strictly lower roles (`editor`, `reviewer`, `viewer`).
 */
export function canManageTargetRole(
  actorRoleSlug: string,
  targetRoleSlug: string,
): boolean {
  if (actorRoleSlug === "owner") {
    return true;
  }
  const actorRank =
    ROLE_HIERARCHY_RANK[actorRoleSlug as SystemRoleSlug] ?? 0;
  const targetRank =
    ROLE_HIERARCHY_RANK[targetRoleSlug as SystemRoleSlug] ?? 100;
  return actorRank > targetRank;
}
