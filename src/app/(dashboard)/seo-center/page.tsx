import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { SeoCenterPanel } from "@/components/shared/seo-center-panel";
import { WorkspaceOnboarding } from "@/components/shared/workspace-onboarding";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasPermission } from "@/config/permissions";
import { getDashboardContext } from "@/core/security/guard";
import { AgentRepository } from "@/modules/agents/repository";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

export default async function SeoCenterPage() {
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

  const service = createMarketingService();
  const agentRepo = new AgentRepository();
  const [keywords, briefs, seoSpecialist, providers] = await Promise.all([
    service.listSeoKeywords(ws.id),
    service.listSeoBriefs(ws.id),
    agentRepo.findAgentBySlug(ws.id, "seo-specialist"),
    agentRepo.listProviders(ws.id),
  ]);

  const activeProviders = providers.filter(
    (p) => p.status === "active" && p.hasApiKey,
  );
  const aiModelOptions: Array<{
    value: string;
    label: string;
    provider: string;
    model: string;
  }> = [];
  const seenOption = new Set<string>();
  const pushOption = (provider: string, model: string, label: string) => {
    const key = `${provider}::${model}`;
    if (!provider || !model || seenOption.has(key)) return;
    seenOption.add(key);
    aiModelOptions.push({ value: key, label, provider, model });
  };

  if (seoSpecialist?.modelProvider && seoSpecialist?.modelName) {
    pushOption(
      seoSpecialist.modelProvider,
      seoSpecialist.modelName,
      `${seoSpecialist.modelProvider} / ${seoSpecialist.modelName} (AI SEO Specialist)`,
    );
  }

  const hasGemini = activeProviders.some((p) => p.provider === "gemini");
  if (hasGemini) {
    pushOption(
      "gemini",
      "gemini-2.5-flash",
      "Gemini · gemini-2.5-flash (Google Search Live)",
    );
    pushOption(
      "gemini",
      "gemini-2.5-pro",
      "Gemini · gemini-2.5-pro (Chuyên sâu + Search Live)",
    );
    pushOption(
      "gemini",
      "gemini-2.0-flash",
      "Gemini · gemini-2.0-flash (Dự phòng + Search Live)",
    );
    pushOption(
      "gemini",
      "gemini-2.5-flash-lite",
      "Gemini · gemini-2.5-flash-lite (Nhanh / Tiết kiệm lượt)",
    );
  }

  for (const p of activeProviders) {
    if (!p.defaultModel) continue;
    pushOption(
      p.provider,
      p.defaultModel,
      `${p.displayName || p.provider} · ${p.defaultModel}`,
    );
  }

  const defaultSeoAgentModel = seoSpecialist
    ? `${seoSpecialist.modelProvider}/${seoSpecialist.modelName}`
    : "gemini/gemini-2.5-flash";

  const canWrite = hasPermission(ws.permissions, "content:write");
  const canRunAi = canWrite && hasPermission(ws.permissions, "agents:execute");

  return (
    <SeoCenterPanel
      key={ws.id}
      workspaceId={ws.id}
      timezone={ws.timezone}
      canWrite={canWrite}
      canRunAi={canRunAi}
      keywords={keywords}
      briefs={briefs}
      aiModelOptions={aiModelOptions}
      defaultSeoAgentModel={defaultSeoAgentModel}
    />
  );
}
