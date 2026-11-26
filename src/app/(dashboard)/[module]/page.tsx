import { notFound, redirect } from "next/navigation";
import { PhaseRoadmapView } from "@/components/shared/phase-roadmap-view";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import { getNavItemBySlug } from "@/config/navigation";
import { getDashboardContext } from "@/core/security/guard";

export const dynamic = "force-dynamic";

interface ModulePageProps {
  params: Promise<{ module: string }>;
}

export default async function UpcomingModulePage({ params }: ModulePageProps) {
  const { module } = await params;
  const item = getNavItemBySlug(module);
  if (!item || item.implemented) {
    notFound();
  }

  const ctx = await getDashboardContext();
  if (!ctx) {
    redirect("/login");
  }
  if (!ctx.activeWorkspace) return <WorkspaceOnboarding />;

  return (
    <PhaseRoadmapView
      item={item}
      workspaceName={ctx.activeWorkspace.name}
    />
  );
}
