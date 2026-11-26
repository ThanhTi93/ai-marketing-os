import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { ContentCalendarPanel } from "@/components/shared/content-calendar-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

export default async function ContentCalendarPage() {
  const ctx = await getDashboardContext();
  if (!ctx) redirect("/login");
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  const ws = ctx.activeWorkspace;
  if (!hasPermission(ws.permissions, "publishing:read")) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Không đủ quyền truy cập</CardTitle>
          </div>
          <CardDescription>
            Vai trò {ws.roleName} không có quyền <code>publishing:read</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const service = createMarketingService();
  const [entries, allContents] = await Promise.all([
    service.listCalendar(ws.id),
    hasPermission(ws.permissions, "content:read")
      ? service.listContents(ws.id)
      : Promise.resolve([]),
  ]);

  const approvedContents = allContents
    .filter(
      (c) =>
        (c.status === "approved" || c.status === "scheduled") &&
        c.approvedVersion !== null,
    )
    .map((c) => ({
      id: c.id,
      title: c.title,
      channel: c.channel,
      approvedVersion: c.approvedVersion,
    }));

  const canSchedule =
    hasPermission(ws.permissions, "publishing:execute") ||
    hasPermission(ws.permissions, "content:approve");

  return (
    <ContentCalendarPanel
      key={ws.id}
      workspaceId={ws.id}
      timezone={ws.timezone}
      canSchedule={canSchedule}
      entries={entries}
      approvedContents={approvedContents}
    />
  );
}
