import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { VideoStudioPanel } from "@/components/shared/video-studio-panel";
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
import { listWorkspaceRenderedVideos } from "@/modules/video-studio/renderer";

export const dynamic = "force-dynamic";

export default async function VideoStudioPage() {
  const ctx = await getDashboardContext();
  if (!ctx) redirect("/login");
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "content:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>content:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const kbService = new KnowledgeService();
  const [profile, initialVideos] = await Promise.all([
    kbService.getBusinessProfile(ws.id).catch(() => ({ brand: null })),
    listWorkspaceRenderedVideos(ws.id),
  ]);

  return (
    <VideoStudioPanel
      workspaceId={ws.id}
      brandName={profile.brand?.name?.trim() || ws.name}
      initialVideos={initialVideos}
    />
  );
}
