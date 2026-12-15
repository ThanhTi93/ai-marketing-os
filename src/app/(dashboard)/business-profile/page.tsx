import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { BusinessProfilePanel } from "@/components/shared/business-profile-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

export default async function BusinessProfilePage() {
  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }
  if (!ctx.activeWorkspace) {
    return <WorkspaceOnboarding />;
  }

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "knowledge:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>knowledge:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const service = new KnowledgeService();
  const profile = await service.getBusinessProfile(ws.id, { bypassCache: true });

  return (
    <BusinessProfilePanel
      key={ws.id}
      workspaceId={ws.id}
      canManage={hasPermission(ws.permissions, "knowledge:manage")}
      brand={profile.brand}
      offerings={profile.offerings}
      personas={profile.personas}
      competitors={profile.competitors}
    />
  );
}
