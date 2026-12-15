import "server-only";
import { generalMarketingOutputSchema } from "@/config/agent-schemas";
import { hasPermission } from "@/config/permissions";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import { AgentRepository } from "@/modules/agents/repository";
import { AgentService } from "@/modules/agents/service";
import { AnalyticsService } from "@/modules/analytics/service";
import { KnowledgeService } from "@/modules/knowledge/service";
import {
  scanPublicChannelUrl,
  synthesizeBusinessProfileSuggestion,
  type ChannelSourceType,
  type ScannedUrlResult,
} from "@/modules/knowledge/url-analyzer";
import { createMarketingService } from "@/modules/marketing/service";
import type { RequestActor } from "@/types/auth";
import { IntegrationsRepository } from "./repository";
import type { AnalyzeChannelPlanInput } from "./schemas";

function actorIdOf(actor: RequestActor): string {
  return actor.type === "user" ? actor.userId : actor.serviceAccountId;
}

export interface ChannelGrowthPlan {
  generatedAt: string;
  platform: string;
  displayName: string;
  targetUrl: string | null;
  scanStatus: "ok" | "blocked" | "error" | "not_applicable";
  scanTitle: string;
  scanNote: string;
  decisionSummary: string;
  summary: string;
  keyPoints: string[];
  recommendedActions: Array<{
    priority: "high" | "medium" | "low";
    action: string;
    expectedOutcome: string;
  }>;
  confidence: number;
  executionId: string;
  ideasCreated: number;
  experimentsCreated: number;
  savedKnowledgeDocId: string | null;
}

export function resolveChannelPublicUrl(params: {
  platform: string;
  accountIdentifier: string;
  endpointUrl: string | null;
  metadata?: Record<string, unknown> | null;
  overridePublicUrl?: string;
}): { url: string | null; sourceType: ChannelSourceType } {
  const sourceType: ChannelSourceType =
    params.platform === "facebook"
      ? "facebook"
      : params.platform === "tiktok"
        ? "tiktok"
        : "website";

  const explicit =
    params.overridePublicUrl?.trim() ||
    (typeof params.metadata?.publicUrl === "string"
      ? params.metadata.publicUrl.trim()
      : "");

  if (explicit) {
    return {
      url: /^https?:\/\//i.test(explicit) ? explicit : `https://${explicit}`,
      sourceType,
    };
  }

  const acc = params.accountIdentifier.trim();
  if (params.platform === "website_cms" || params.platform === "gsc") {
    if (/^https?:\/\//i.test(acc)) return { url: acc, sourceType: "website" };
    if (acc.includes(".")) return { url: `https://${acc}`, sourceType: "website" };
    if (params.endpointUrl) {
      try {
        return { url: new URL(params.endpointUrl).origin, sourceType: "website" };
      } catch {
        return { url: null, sourceType: "website" };
      }
    }
    return { url: null, sourceType: "website" };
  }

  if (params.platform === "facebook") {
    if (/^https?:\/\//i.test(acc)) return { url: acc, sourceType: "facebook" };
    return {
      url: `https://www.facebook.com/${acc.replace(/^@/, "")}`,
      sourceType: "facebook",
    };
  }

  if (params.platform === "tiktok") {
    if (/^https?:\/\//i.test(acc)) return { url: acc, sourceType: "tiktok" };
    const handle = acc.startsWith("@") ? acc : `@${acc}`;
    return { url: `https://www.tiktok.com/${handle}`, sourceType: "tiktok" };
  }

  return { url: null, sourceType: "website" };
}

function platformGuidanceLabel(platform: string): string {
  switch (platform) {
    case "facebook":
      return "Facebook Page (tăng tiếp cận tự nhiên, tương tác bình luận/inbox, thu thập Lead & lịch đăng bài đa định dạng)";
    case "tiktok":
      return "Kênh TikTok (hook 3 giây đầu, series video ngắn, kịch bản storyboard chuyển đổi & tăng follow/lead)";
    case "website_cms":
    case "gsc":
    case "ga4":
      return "Website & SEO (tối ưu từ khóa, bài blog chuyển đổi, Topic Cluster, trải nghiệm trang đích & thu Lead)";
    default:
      return platform;
  }
}

export async function analyzeIntegrationAndBuildGrowthPlan(params: {
  actor: RequestActor;
  actorPermissions: readonly string[];
  workspaceId: string;
  integrationId: string;
  input: AnalyzeChannelPlanInput;
  correlationId: string;
}) {
  if (!hasPermission(params.actorPermissions, "agents:execute")) {
    throw new ForbiddenError(
      "Cần quyền agents:execute để AI phân tích kênh và lập kế hoạch phát triển.",
    );
  }

  const intRepo = new IntegrationsRepository();
  const existing = await intRepo.findIntegrationWithSecret(
    params.workspaceId,
    params.integrationId,
  );
  if (!existing) {
    throw new NotFoundError("Không tìm thấy kết nối kênh trong workspace.");
  }

  const resolvedTarget = resolveChannelPublicUrl({
    platform: existing.platform,
    accountIdentifier: existing.accountIdentifier,
    endpointUrl: existing.endpointUrl,
    metadata: existing.metadata,
    overridePublicUrl: params.input.publicUrl || undefined,
  });

  let safeTargetUrl: string | null = null;
  if (resolvedTarget.url) {
    safeTargetUrl = assertSafeOutboundUrl(resolvedTarget.url).toString();
  }

  // 1. Scan channel public URL safely (never fabricates if blocked)
  let scan: ScannedUrlResult | null = null;
  if (safeTargetUrl) {
    scan = await scanPublicChannelUrl(resolvedTarget.sourceType, safeTargetUrl);
  }

  const kbService = new KnowledgeService();
  const profile = await kbService.getBusinessProfile(params.workspaceId);

  // 2. Optionally save scanned channel data to Knowledge Base
  let savedKnowledgeDocId: string | null = null;
  if (
    params.input.saveToKnowledgeBase &&
    scan?.status === "ok" &&
    params.actor.type === "user" &&
    hasPermission(params.actorPermissions, "knowledge:manage")
  ) {
    const suggestion = synthesizeBusinessProfileSuggestion([scan]);
    const kbs = await kbService.listKnowledgeBases(params.workspaceId);
    if (kbs[0]) {
      const doc = await kbService.createDocument(
        params.actor,
        params.workspaceId,
        {
          knowledgeBaseId: kbs[0].id,
          title: `[Phân tích kênh ${existing.displayName}] ${scan.title || safeTargetUrl}`,
          sourceType: "website_import",
          content: suggestion.knowledgeDocContent,
          tags: ["channel-audit", existing.platform],
        },
        params.correlationId,
      );
      savedKnowledgeDocId = doc.document.id;
    }
  }

  // 3. Execute AI Marketing Director to build the tailored Growth Plan
  const agentRepo = new AgentRepository();
  const agentService = new AgentService();
  const strategist =
    (await agentRepo.findAgentBySlug(params.workspaceId, "marketing-director")) ??
    (await agentRepo.findAgentBySlug(params.workspaceId, "growth-optimizer"));

  if (!strategist) {
    throw new NotFoundError(
      "Chưa khởi tạo đội ngũ 18 AI Agent trong workspace. Hãy vào mục AI Workforce -> Khởi tạo 18 AI Agent mặc định.",
    );
  }

  const channelContext = [
    `Kênh đang phân tích: ${existing.displayName} (${existing.platform})`,
    `Định danh kênh: ${existing.accountIdentifier}`,
    safeTargetUrl ? `Đường dẫn công khai: ${safeTargetUrl}` : null,
    `Mục tiêu kênh: ${platformGuidanceLabel(existing.platform)}`,
    profile.brand
      ? `Thương hiệu: ${profile.brand.name} — Ngành: ${profile.brand.industry || "Chưa rõ"} — Mô tả: ${profile.brand.description.slice(0, 800)}`
      : null,
    scan
      ? scan.status === "ok"
        ? `Dữ liệu thực tế quét được từ kênh (dữ liệu ngoài chưa kiểm chứng):\n- Tiêu đề: ${scan.title}\n- Mô tả: ${scan.description}\n- Các mục chính: ${scan.headings.slice(0, 10).join(" | ")}\n- Trích đoạn nội dung: ${scan.excerpt.slice(0, 2500)}`
        : `Trạng thái quét URL công khai: ${scan.status} (${scan.note}). Hãy lập kế hoạch dựa trên thông tin thương hiệu & Kho Tri Thức hiện có, đồng thời nêu rõ giả định.`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const exec = await agentService.executeAgent({
    actor: params.actor,
    actorPermissions: params.actorPermissions,
    workspaceId: params.workspaceId,
    agentId: strategist.id,
    input: {
      input: {
        prompt:
          params.input.goal?.trim() ||
          `Phân tích hiện trạng kênh "${existing.displayName}" (${existing.platform}) và lập kế hoạch phát triển chi tiết 30 ngày tiếp theo (điểm cần tối ưu, trụ cột nội dung, lịch đăng, hành động ưu tiên high/medium/low và kết quả kỳ vọng).`,
        language: "vi",
      },
      context: channelContext.slice(0, 11_000),
    },
    correlationId: params.correlationId,
  });

  const parsedPlan = generalMarketingOutputSchema.safeParse(
    exec.execution.outputPayload,
  );
  if (exec.execution.status !== "completed" || !parsedPlan.success) {
    throw new ValidationError(
      "AI không trả về kế hoạch phát triển hợp lệ theo chuẩn general_marketing_v1. Vui lòng thử lại.",
    );
  }

  // 4. Auto-generate concrete Ideas & Growth Experiments for this channel
  let ideasCreated = 0;
  let experimentsCreated = 0;
  const canWriteContent = hasPermission(params.actorPermissions, "content:write");

  if (params.input.generateIdeas && canWriteContent) {
    try {
      const mktService = createMarketingService();
      const ideasRes = await mktService.generateIdeas({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        input: {
          topic: `Kế hoạch phát triển kênh ${existing.displayName} (${existing.platform}): ${parsedPlan.data.decisionSummary.slice(0, 220)}`,
          desiredCount: 5,
        },
        correlationId: params.correlationId,
      });
      ideasCreated = ideasRes.ideas.length;
    } catch {
      // Non-fatal: still return & persist the strategic growth plan
    }
  }

  if (params.input.createExperiments && canWriteContent) {
    try {
      const analyticsService = new AnalyticsService();
      const topActions = parsedPlan.data.recommendedActions.slice(0, 2);
      for (const act of topActions) {
        await analyticsService.createExperiment({
          actor: params.actor,
          workspaceId: params.workspaceId,
          input: {
            title: `[${existing.displayName}] ${act.action.slice(0, 120)}`,
            channel:
              existing.platform === "website_cms" ? "website" : existing.platform,
            hypothesis: act.expectedOutcome,
            metricToTrack:
              existing.platform === "website_cms"
                ? "Organic Traffic & Lead Form"
                : existing.platform === "tiktok"
                  ? "View 3s / Follow / Bio Click"
                  : "Reach / Inbox / Lead",
            nextAction: act.action,
          },
          correlationId: params.correlationId,
        });
        experimentsCreated++;
      }
    } catch {
      // Non-fatal
    }
  }

  const plan: ChannelGrowthPlan = {
    generatedAt: new Date().toISOString(),
    platform: existing.platform,
    displayName: existing.displayName,
    targetUrl: safeTargetUrl,
    scanStatus: scan ? scan.status : "not_applicable",
    scanTitle: scan?.title ?? "",
    scanNote:
      scan?.note ??
      "Không có URL công khai — lập kế hoạch từ thông tin kênh & Kho Tri Thức.",
    decisionSummary: parsedPlan.data.decisionSummary,
    summary: parsedPlan.data.summary,
    keyPoints: parsedPlan.data.keyPoints,
    recommendedActions: parsedPlan.data.recommendedActions,
    confidence: parsedPlan.data.confidence,
    executionId: exec.execution.id,
    ideasCreated,
    experimentsCreated,
    savedKnowledgeDocId,
  };

  // 5. Persist latestGrowthPlan & publicUrl in platform_integrations.metadata
  const nextMetadata: Record<string, unknown> = {
    ...(existing.metadata ?? {}),
    ...(safeTargetUrl ? { publicUrl: safeTargetUrl } : {}),
    latestGrowthPlan: plan,
  };
  const updatedIntegration = await intRepo.updateIntegration(
    params.workspaceId,
    existing.id,
    { metadata: nextMetadata },
  );

  await recordAuditLog({
    workspaceId: params.workspaceId,
    actorType: params.actor.type === "user" ? "user" : "service",
    actorId: actorIdOf(params.actor),
    action: "integrations.channel_growth_plan_generated",
    resourceType: "platform_integration",
    resourceId: existing.id,
    correlationId: params.correlationId,
    metadata: {
      platform: existing.platform,
      scanStatus: plan.scanStatus,
      ideasCreated,
      experimentsCreated,
      executionId: exec.execution.id,
    },
  });

  return {
    integration: updatedIntegration,
    plan,
  };
}
