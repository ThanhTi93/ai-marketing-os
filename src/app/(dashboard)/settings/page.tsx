import { redirect } from "next/navigation";
import { SettingsWorkspacePanel } from "@/components/shared/settings-workspace-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  const canManageWorkspace = hasPermission(ws.permissions, "workspace:manage");
  const canReadMembers = hasPermission(ws.permissions, "members:read");
  const canManageMembers = hasPermission(ws.permissions, "members:manage");
  const canManageServiceAccounts = hasPermission(
    ws.permissions,
    "service_accounts:manage",
  );

  const service = new WorkspaceService();
  const [members, serviceAccounts] = await Promise.all([
    canReadMembers ? service.listMembers(ws.id) : Promise.resolve([]),
    canManageServiceAccounts
      ? service.listServiceAccounts(ws.id)
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Cài đặt Workspace</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Quản lý cấu hình doanh nghiệp, thành viên phân quyền RBAC và tài khoản
          dịch vụ tích hợp tự động hóa n8n.
        </p>
      </div>

      {/* key={ws.id} resets client form & one-time token state cleanly on workspace switch */}
      <SettingsWorkspacePanel
        key={ws.id}
        workspace={{
          id: ws.id,
          name: ws.name,
          slug: ws.slug,
          timezone: ws.timezone,
          locale: ws.locale,
          roleSlug: ws.roleSlug,
          roleName: ws.roleName,
        }}
        canManageWorkspace={canManageWorkspace}
        canReadMembers={canReadMembers}
        canManageMembers={canManageMembers}
        canManageServiceAccounts={canManageServiceAccounts}
        members={members.map((m) => ({
          ...m,
          joinedAt: m.joinedAt.toISOString(),
        }))}
        serviceAccounts={serviceAccounts.map((sa) => ({
          ...sa,
          expiresAt: sa.expiresAt ? sa.expiresAt.toISOString() : null,
          lastUsedAt: sa.lastUsedAt ? sa.lastUsedAt.toISOString() : null,
          createdAt: sa.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
