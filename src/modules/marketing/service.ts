import "server-only";
import crypto from "crypto";
import { hasPermission } from "@/config/permissions";
import { evaluateContentQualityGate } from "@/core/evaluation/quality-gate";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import { desc, eq } from "drizzle-orm";
import { slugify } from "@/lib/utils";
import { getDb } from "@/database";
import { agentCommandRuns, type ContentVisualBrief } from "@/database/schema";
import { AgentRepository } from "@/modules/agents/repository";
import { AgentService } from "@/modules/agents/service";
import {
  inspectWorkspaceWebsiteCmsSchema,
  isAllowedCmsCollection,
} from "@/modules/integrations/website-cms-write";
import { normalizeVietnameseText } from "@/modules/knowledge/chunker";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import { KnowledgeService } from "@/modules/knowledge/service";
import type { RequestActor, UserActor } from "@/types/auth";
import { MarketingRepository } from "./repository";
import { renderPostVisualImage } from "./visual-renderer";
import type {
  ApprovalDecisionInput,
  CreateCampaignInput,
  CreateContentInput,
  CreateContentVersionInput,
  CreateSeoKeywordInput,
  CreateTrendInput,
  GenerateIdeasInput,
  GenerateSeoBriefInput,
  RunResearchInput,
  RunTrendDiscoveryInput,
  ScheduleCalendarInput,
} from "./schemas";

function actorIdOf(actor: RequestActor): string {
  return actor.type === "user" ? actor.userId : actor.serviceAccountId;
}

export class MarketingService {
  constructor(
    private readonly repo: MarketingRepository = new MarketingRepository(),
    private readonly agentRepo: AgentRepository = new AgentRepository(),
    private readonly agentService: AgentService = new AgentService(),
    private readonly knowledgeRepo: KnowledgeRepository = new KnowledgeRepository(),
    private readonly audit: typeof recordAuditLog = recordAuditLog,
  ) {}

  private async findAgentBySlugOrThrow(workspaceId: string, slug: string) {
    const agent = await this.agentRepo.findAgentBySlug(workspaceId, slug);
    if (!agent) {
      throw new NotFoundError(
        `Chưa khởi tạo Agent '${slug}' trong workspace. Hãy vào mục AI Workforce -> "Khởi tạo 18 AI Agent mặc định" trước.`,
      );
    }
    return agent;
  }

  private async generateChannelSeoGuidance(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    channel: string;
    seedTopic: string;
    context?: string;
    correlationId: string;
  }): Promise<{
    primaryKeyword: string;
    metaTitle: string;
    metaDescription: string;
    slug: string;
    promptBlock: string;
  } | null> {
    const seoAgent = await this.agentRepo.findAgentBySlug(
      params.workspaceId,
      "seo-specialist",
    );
    if (!seoAgent || seoAgent.status !== "active") {
      return null;
    }

    const seedKeyword = params.seedTopic.replace(/\s+/g, " ").trim().slice(0, 140);
    const channelInstruction =
      params.channel === "website" || params.channel === "landing_page"
        ? `Lập SEO Content Brief đầy đủ (Search Intent, từ khóa chính/phụ, cấu trúc H1/H2/H3, Meta Title/Description, Slug, Internal Link) cho bài viết ${params.channel.toUpperCase()} về: "${seedKeyword}"`
        : params.channel === "tiktok"
          ? `Phân tích TikTok SEO (từ khóa nói trong Hook 3s đầu, text trên màn hình, caption tìm kiếm và hashtag ngách — KHÔNG lập dàn ý H1/H2/H3 kiểu blog) cho video TikTok về: "${seedKeyword}"`
          : `Phân tích Facebook Search SEO & Search Intent (2-3 từ khóa tự nhiên đặt trong 2 dòng đầu trước nút Xem thêm, từ khóa phụ và hashtag ngách — KHÔNG lập dàn ý H1/H2/H3 kiểu blog) cho bài đăng Facebook về: "${seedKeyword}"`;

    try {
      const exec = await this.agentService.executeAgent({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        agentId: seoAgent.id,
        input: {
          input: {
            prompt: channelInstruction,
            seedKeyword,
          },
          context: params.context || undefined,
        },
        correlationId: params.correlationId,
      });

      if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
        return null;
      }

      const out = exec.execution.outputPayload as {
        primaryKeyword?: string;
        searchIntent?: string;
        secondaryKeywords?: string[];
        metaTitle?: string;
        metaDescription?: string;
        slug?: string;
        headingStructure?: string[];
      };

      const primaryKeyword = String(out.primaryKeyword ?? seedKeyword).slice(0, 180);
      const secondaryKeywords = Array.isArray(out.secondaryKeywords)
        ? out.secondaryKeywords.map(String).slice(0, 6)
        : [];
      const headings = Array.isArray(out.headingStructure)
        ? out.headingStructure.map(String).slice(0, 8)
        : [];

      const lines = [
        `--- CHỈ DẪN TỐI ƯU TÌM KIẾM TỪ AI SEO SPECIALIST (${params.channel.toUpperCase()}) ---`,
        `Từ khóa chính: ${primaryKeyword}`,
        out.searchIntent ? `Search Intent: ${out.searchIntent}` : "",
        secondaryKeywords.length > 0
          ? `Từ khóa phụ / Hashtag gợi ý: ${secondaryKeywords.join(", ")}`
          : "",
        (params.channel === "website" || params.channel === "landing_page") &&
        headings.length > 0
          ? `Cấu trúc Heading đề xuất:\n${headings.map((h) => `- ${h}`).join("\n")}`
          : "",
      ].filter(Boolean);

      return {
        primaryKeyword,
        metaTitle: String(out.metaTitle ?? "").slice(0, 120),
        metaDescription: String(out.metaDescription ?? "").slice(0, 300),
        slug: slugify(String(out.slug || primaryKeyword)).slice(0, 140),
        promptBlock: lines.join("\n"),
      };
    } catch {
      return null;
    }
  }

  private async generateVisualBriefForContent(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    channel: string;
    title: string;
    hook: string;
    body: string;
    cta?: string;
    correlationId: string;
  }): Promise<ContentVisualBrief | undefined> {
    const visualSlug =
      params.channel === "tiktok" ? "thumbnail-designer" : "visual-designer";
    const visualAgent = await this.agentRepo.findAgentBySlug(
      params.workspaceId,
      visualSlug,
    );
    if (!visualAgent || visualAgent.status !== "active") {
      return undefined;
    }

    const promptText =
      visualSlug === "thumbnail-designer"
        ? `Thiết kế ảnh bìa (Thumbnail 9:16) cho video "${params.title}" (kênh ${params.channel}): nêu rõ text hook 3-5 từ, Safe Zone TikTok/Reels, 2 phương án A/B và prompt tạo ảnh nền.`
        : `Thiết kế concept hình ảnh / banner cho bài đăng ${params.channel.toUpperCase()} "${params.title}": nêu rõ tỷ lệ khung hình (1:1 hoặc 4:5), bảng màu thương hiệu, điểm nhấn thị giác, dòng chữ ngắn trên ảnh (<= 7 từ) và prompt tạo ảnh chi tiết.`;

    try {
      const exec = await this.agentService.executeAgent({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        agentId: visualAgent.id,
        input: {
          input: { prompt: promptText, language: "vi" },
          context: [
            `Tiêu đề: ${params.title}`,
            params.hook ? `Hook: ${params.hook}` : "",
            `Nội dung tóm tắt:\n${params.body.slice(0, 1400)}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
        correlationId: params.correlationId,
      });

      if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
        return undefined;
      }

      const out = exec.execution.outputPayload as {
        decisionSummary?: unknown;
        summary?: unknown;
        keyPoints?: unknown;
        recommendedActions?: Array<{
          priority?: string;
          action?: string;
          expectedOutcome?: string;
        }>;
      };

      const recommendedActions: ContentVisualBrief["recommendedActions"] =
        Array.isArray(out.recommendedActions)
          ? out.recommendedActions
              .filter((a) => a && typeof a.action === "string")
              .slice(0, 8)
              .map((a) => {
                const priority: "high" | "medium" | "low" =
                  a.priority === "high"
                    ? "high"
                    : a.priority === "low"
                      ? "low"
                      : "medium";
                return {
                  priority,
                  action: String(a.action),
                  expectedOutcome: String(a.expectedOutcome ?? ""),
                };
              })
          : [];

      const briefSummary = String(out.summary ?? "");
      const briefKeyPoints = Array.isArray(out.keyPoints)
        ? out.keyPoints.map(String).slice(0, 10)
        : [];
      const visualPrompt = [
        briefSummary,
        ...briefKeyPoints.slice(0, 3),
        ...recommendedActions.slice(0, 2).map((a) => a.action),
      ]
        .filter(Boolean)
        .join(". ");

      let renderedImage: {
        imageUrl: string;
        imageSource: "ai_imagen" | "brand_compositor";
        imagePrompt: string;
        imageNote: string;
      } | null = null;
      if (process.env.NODE_ENV !== "test") {
        try {
          renderedImage = await renderPostVisualImage({
            workspaceId: params.workspaceId,
            channel: params.channel,
            title: params.title,
            hook: params.hook,
            body: params.body,
            cta: params.cta ?? "",
            visualPrompt,
          });
        } catch {
          renderedImage = null;
        }
      }

      return {
        agentSlug: visualSlug,
        agentName: visualAgent.name,
        decisionSummary: String(out.decisionSummary ?? ""),
        summary: briefSummary,
        keyPoints: briefKeyPoints,
        recommendedActions,
        executionId: exec.execution.id,
        imageUrl: renderedImage?.imageUrl,
        imageSource: renderedImage?.imageSource,
        imagePrompt: renderedImage?.imagePrompt,
        imageNote: renderedImage?.imageNote,
      };
    } catch {
      // Visual design failure is non-fatal so text content creation still completes
      return undefined;
    }
  }

  async generateImageForContent(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    contentId: string;
    correlationId: string;
    preferredImageUrls?: string[];
  }) {
    const detail = await this.getContentDetail(
      params.workspaceId,
      params.contentId,
    );
    const latest = detail.versions[0];
    if (!latest) {
      throw new ValidationError("Bài viết chưa có nội dung để tạo hình ảnh.");
    }

    let resolvedPreferredUrls = params.preferredImageUrls;
    if (!resolvedPreferredUrls || resolvedPreferredUrls.length === 0) {
      try {
        const kbSvc = new KnowledgeService();
        const kbMatch = await kbSvc.findBestMatchingProductDocument(
          params.workspaceId,
          latest.title,
        );
        if (kbMatch && kbMatch.imageUrls.length > 0) {
          resolvedPreferredUrls = kbMatch.imageUrls;
        }
      } catch {
        // non-fatal
      }
    }

    let visualBrief = latest.seoMeta?.visualBrief;
    if (!visualBrief && (!resolvedPreferredUrls || resolvedPreferredUrls.length === 0)) {
      try {
        visualBrief = await this.generateVisualBriefForContent({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          channel: detail.item.channel,
          title: latest.title,
          hook: latest.hook,
          body: latest.body,
          cta: latest.cta,
          correlationId: params.correlationId,
        });
      } catch {
        // Non-fatal: proceed to renderPostVisualImage with fallback brief
      }
    }

    const promptText = [
      visualBrief?.summary,
      ...(visualBrief?.keyPoints ?? []).slice(0, 3),
      ...(visualBrief?.recommendedActions ?? []).slice(0, 2).map((a) => a.action),
    ]
      .filter(Boolean)
      .join(". ");

    const designerSlug =
      detail.item.channel === "tiktok"
        ? "thumbnail-designer"
        : "visual-designer";
    const designerAgent = await this.agentRepo
      .findAgentBySlug(params.workspaceId, designerSlug)
      .catch(() => null);
    const bizProfile = await this.knowledgeRepo
      .getBusinessProfile(params.workspaceId)
      .catch(() => null);

    const rendered = await renderPostVisualImage({
      workspaceId: params.workspaceId,
      channel: detail.item.channel,
      title: latest.title,
      hook: latest.hook,
      body: latest.body,
      cta: latest.cta,
      visualPrompt: promptText || latest.title,
      preferredImageUrls: resolvedPreferredUrls,
      websiteUrl: bizProfile?.brand?.websiteUrl ?? undefined,
      preferredImageModel:
        designerAgent?.modelProvider === "gemini" &&
        /image/i.test(designerAgent.modelName)
          ? designerAgent.modelName
          : undefined,
      preferredTextModel:
        designerAgent?.modelProvider === "gemini" &&
        !/image/i.test(designerAgent.modelName)
          ? designerAgent.modelName
          : undefined,
    });

    const nextVisualBrief: ContentVisualBrief = visualBrief
      ? {
          ...visualBrief,
          imageUrl: rendered.imageUrl,
          imageSource: rendered.imageSource,
          imagePrompt: rendered.imagePrompt,
          imageNote: rendered.imageNote,
        }
      : {
          agentSlug:
            detail.item.channel === "tiktok"
              ? "thumbnail-designer"
              : "visual-designer",
          agentName:
            detail.item.channel === "tiktok"
              ? "AI Thumbnail Designer"
              : "AI Visual Designer",
          decisionSummary: `Ảnh thiết kế cho ${detail.item.channel}`,
          summary: `Ảnh ${rendered.width}x${rendered.height} cho "${latest.title}".`,
          keyPoints: [],
          recommendedActions: [],
          imageUrl: rendered.imageUrl,
          imageSource: rendered.imageSource,
          imagePrompt: rendered.imagePrompt,
          imageNote: rendered.imageNote,
        };

    const updated = await this.repo.appendContentVersion({
      workspaceId: params.workspaceId,
      contentItemId: detail.item.id,
      title: latest.title,
      hook: latest.hook,
      body: latest.body,
      cta: latest.cta,
      hashtags: latest.hashtags,
      seoMeta: {
        ...latest.seoMeta,
        visualBrief: nextVisualBrief,
      },
      changeSummary: "Đính kèm ảnh thiết kế cho bài đăng",
      createdByType: params.actor.type === "user" ? "user" : "service",
      createdById: actorIdOf(params.actor),
      executionId: nextVisualBrief.executionId ?? null,
      incrementRevisionCount: false,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "content.image_generated",
      resourceType: "content_item",
      resourceId: detail.item.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: {
        imageId: rendered.imageId,
        imageSource: rendered.imageSource,
      },
    });

    return {
      imageUrl: rendered.imageUrl,
      imageSource: rendered.imageSource,
      width: rendered.width,
      height: rendered.height,
      version: updated?.version ?? latest,
      visualBrief: nextVisualBrief,
    };
  }

  // --- Research ---
  async listResearch(workspaceId: string) {
    return this.repo.listResearch(workspaceId);
  }

  async runResearch(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    input: RunResearchInput;
    correlationId: string;
  }) {
    const agent = await this.findAgentBySlugOrThrow(
      params.workspaceId,
      "market-researcher",
    );

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: agent.id,
      input: {
        input: {
          prompt: `Nghiên cứu thị trường về chủ đề: ${params.input.topic}`,
          marketSegment: params.input.marketSegment,
        },
        context: params.input.context,
      },
      correlationId: params.correlationId,
    });

    if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
      throw new ValidationError(
        exec.execution.errorMessage ?? "AI Market Researcher thực thi thất bại.",
      );
    }

    const out = exec.execution.outputPayload as {
      topic?: string;
      decisionSummary?: string;
      insights?: Array<{
        finding: string;
        evidence: string;
        brandRelevanceScore: number;
      }>;
      unmetNeeds?: string[];
      sources?: Array<{ title: string; reference: string; verified: boolean }>;
      limitations?: string[];
    };

    const research = await this.repo.createResearch({
      workspaceId: params.workspaceId,
      title: out.topic ?? params.input.topic,
      topic: params.input.topic,
      marketSegment: params.input.marketSegment,
      summary: out.decisionSummary ?? "",
      insights: out.insights ?? [],
      unmetNeeds: out.unmetNeeds ?? [],
      sources: out.sources ?? [],
      limitations: out.limitations ?? [],
      executionId: exec.execution.id,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "market_research.created",
      resourceType: "market_research",
      resourceId: research.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
    });

    return { research, executionId: exec.execution.id };
  }

  // --- Trends ---
  async listTrends(workspaceId: string) {
    return this.repo.listTrends(workspaceId);
  }

  async createTrend(
    actor: UserActor,
    workspaceId: string,
    input: CreateTrendInput,
    correlationId: string,
  ) {
    let safeUrl: string | null = null;
    if (input.sourceUrl) {
      safeUrl = assertSafeOutboundUrl(input.sourceUrl).toString();
    }

    const trend = await this.repo.createTrend({
      workspaceId,
      title: input.title,
      topic: input.topic,
      sourceName: input.sourceName,
      sourceUrl: safeUrl,
      brandRelevanceScore: input.brandRelevanceScore,
      summary: input.summary,
      verified: input.verified,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "trend.created",
      resourceType: "marketing_trend",
      resourceId: trend.id,
      correlationId,
      ipAddress: actor.ipAddress,
    });

    return trend;
  }

  async runTrendDiscovery(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    input: RunTrendDiscoveryInput;
    correlationId: string;
  }) {
    const agent = await this.findAgentBySlugOrThrow(
      params.workspaceId,
      "trend-hunter",
    );

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: agent.id,
      input: {
        input: {
          prompt: `Phân tích xu hướng liên quan đến: ${params.input.topic}`,
        },
        context: params.input.context,
      },
      correlationId: params.correlationId,
    });

    if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
      throw new ValidationError(
        exec.execution.errorMessage ?? "AI Trend Hunter thực thi thất bại.",
      );
    }

    const out = exec.execution.outputPayload as {
      insights?: Array<{
        finding: string;
        evidence: string;
        brandRelevanceScore: number;
      }>;
      sources?: Array<{ title: string; reference: string; verified: boolean }>;
    };

    const createdTrends = [];
    for (const insight of out.insights ?? []) {
      const t = await this.repo.createTrend({
        workspaceId: params.workspaceId,
        title: insight.finding.slice(0, 180),
        topic: params.input.topic,
        sourceName: out.sources?.[0]?.title ?? "AI Trend Hunter",
        sourceUrl: null,
        brandRelevanceScore: insight.brandRelevanceScore,
        summary: insight.evidence,
        verified: out.sources?.[0]?.verified ?? false,
      });
      createdTrends.push(t);
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "trends.discovered_ai",
      resourceType: "marketing_trend",
      resourceId: exec.execution.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: { count: createdTrends.length, topic: params.input.topic },
    });

    return { trends: createdTrends, executionId: exec.execution.id };
  }

  async updateTrendStatus(
    actor: RequestActor,
    workspaceId: string,
    trendId: string,
    status: string,
    correlationId: string,
  ) {
    const updated = await this.repo.updateTrendStatus(
      workspaceId,
      trendId,
      status,
    );
    if (!updated) throw new NotFoundError("Không tìm thấy xu hướng.");
    await this.audit({
      workspaceId,
      actorType: actor.type,
      actorId: actorIdOf(actor),
      action: "trend.status_updated",
      resourceType: "marketing_trend",
      resourceId: trendId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { status },
    });
    return updated;
  }

  // --- Campaigns ---
  async listCampaigns(workspaceId: string) {
    return this.repo.listCampaigns(workspaceId);
  }

  async createCampaign(
    actor: UserActor,
    workspaceId: string,
    input: CreateCampaignInput,
    correlationId: string,
  ) {
    const baseSlug = slugify(input.name) || "campaign";
    const campaign = await this.repo.createCampaign({
      workspaceId,
      name: input.name,
      slug: `${baseSlug.slice(0, 48)}-${crypto.randomBytes(3).toString("hex")}`,
      objective: input.objective,
      targetAudience: input.targetAudience,
      channels: [...input.channels],
      status: input.status,
      startDate: input.startDate ? new Date(input.startDate) : null,
      endDate: input.endDate ? new Date(input.endDate) : null,
      createdByUserId: actor.userId,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "campaign.created",
      resourceType: "campaign",
      resourceId: campaign.id,
      correlationId,
      ipAddress: actor.ipAddress,
    });

    return campaign;
  }

  // --- Ideas (Deduplication + Scoring) ---
  async listIdeas(workspaceId: string) {
    return this.repo.listIdeas(workspaceId);
  }

  async generateIdeas(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    input: GenerateIdeasInput;
    correlationId: string;
  }) {
    if (params.input.campaignId) {
      const camp = await this.repo.findCampaignById(
        params.workspaceId,
        params.input.campaignId,
      );
      if (!camp) {
        throw new ValidationError("Chiến dịch không tồn tại trong workspace này.");
      }
    }

    const agent = await this.findAgentBySlugOrThrow(
      params.workspaceId,
      "idea-generator",
    );

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: agent.id,
      input: {
        input: {
          prompt: `Tạo ${params.input.desiredCount} ý tưởng nội dung cho chủ đề: ${params.input.topic}`,
          desiredCount: params.input.desiredCount,
        },
        context: params.input.context,
      },
      correlationId: params.correlationId,
    });

    if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
      throw new ValidationError(
        exec.execution.errorMessage ?? "AI Idea Generator thực thi thất bại.",
      );
    }

    const out = exec.execution.outputPayload as {
      ideas?: Array<{
        title: string;
        channel: string;
        targetPersona: string;
        hook: string;
        cta: string;
        score: number;
        rationale: string;
      }>;
    };

    const rawIdeas = out.ideas ?? [];
    const normalizedList = rawIdeas.map((i) =>
      normalizeVietnameseText(i.title).trim(),
    );
    const existingNormSet = await this.repo.findExistingNormalizedIdeaTitles(
      params.workspaceId,
      normalizedList,
    );

    const seenInBatch = new Set<string>();
    const rowsToInsert = rawIdeas.map((idea) => {
      const norm = normalizeVietnameseText(idea.title).trim();
      const isDuplicate = existingNormSet.has(norm) || seenInBatch.has(norm);
      seenInBatch.add(norm);
      return {
        workspaceId: params.workspaceId,
        campaignId: params.input.campaignId ?? null,
        title: idea.title,
        normalizedTitle: norm,
        channel: idea.channel,
        targetPersona: idea.targetPersona,
        hook: idea.hook,
        cta: idea.cta,
        score: idea.score,
        rationale: idea.rationale,
        isDuplicate,
        status: isDuplicate ? "rejected" : "new",
        executionId: exec.execution.id,
      };
    });

    const saved = await this.repo.createIdeasBatch(rowsToInsert);
    const duplicatesDetected = rowsToInsert.filter((r) => r.isDuplicate).length;

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "ideas.generated_ai",
      resourceType: "content_idea",
      resourceId: exec.execution.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: { count: saved.length, duplicatesDetected },
    });

    return {
      ideas: saved,
      duplicatesDetected,
      executionId: exec.execution.id,
    };
  }

  async updateIdeaStatus(
    actor: RequestActor,
    workspaceId: string,
    ideaId: string,
    status: string,
    correlationId: string,
  ) {
    const updated = await this.repo.updateIdeaStatus(workspaceId, ideaId, status);
    if (!updated) throw new NotFoundError("Không tìm thấy ý tưởng nội dung.");
    await this.audit({
      workspaceId,
      actorType: actor.type,
      actorId: actorIdOf(actor),
      action: "idea.status_updated",
      resourceType: "content_idea",
      resourceId: ideaId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { status },
    });
    return updated;
  }

  async deleteIdea(
    actor: RequestActor,
    workspaceId: string,
    ideaId: string,
    correlationId: string,
  ) {
    const deleted = await this.repo.deleteIdea(workspaceId, ideaId);
    if (!deleted) throw new NotFoundError("Không tìm thấy ý tưởng nội dung.");
    await this.audit({
      workspaceId,
      actorType: actor.type,
      actorId: actorIdOf(actor),
      action: "idea.deleted",
      resourceType: "content_idea",
      resourceId: ideaId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { title: deleted.title },
    });
    return deleted;
  }

  async deleteContentItem(
    actor: RequestActor,
    workspaceId: string,
    contentId: string,
    correlationId: string,
  ) {
    const deleted = await this.repo.deleteContentItem(workspaceId, contentId);
    if (!deleted) throw new NotFoundError("Không tìm thấy bài viết nội dung.");
    await this.audit({
      workspaceId,
      actorType: actor.type,
      actorId: actorIdOf(actor),
      action: "content.deleted",
      resourceType: "content_item",
      resourceId: contentId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { title: deleted.title, status: deleted.status },
    });
    return deleted;
  }

  // --- Content Studio, Quality Gate, Revision Loop & Approval ---
  async listContents(workspaceId: string) {
    return this.repo.listContents(workspaceId);
  }

  async getContentDetail(workspaceId: string, contentId: string) {
    const detail = await this.repo.getContentDetail(workspaceId, contentId);
    if (!detail) {
      throw new NotFoundError("Không tìm thấy bài viết trong workspace này.");
    }
    return detail;
  }

  async createContent(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    input: CreateContentInput;
    correlationId: string;
  }) {
    if (params.input.campaignId) {
      const camp = await this.repo.findCampaignById(
        params.workspaceId,
        params.input.campaignId,
      );
      if (!camp) {
        throw new ValidationError("Chiến dịch không tồn tại trong workspace này.");
      }
    }

    let ideaContext = "";
    let ideaTargetCollection: string | undefined;
    if (params.input.ideaId) {
      const idea = await this.repo.findIdeaById(
        params.workspaceId,
        params.input.ideaId,
      );
      if (!idea) {
        throw new ValidationError("Ý tưởng không tồn tại trong workspace này.");
      }
      const colMatch = /\[Bảng Website:\s*([a-z0-9_]+)\]/i.exec(
        idea.rationale ?? "",
      );
      if (colMatch?.[1] && isAllowedCmsCollection(colMatch[1])) {
        ideaTargetCollection = colMatch[1].toLowerCase();
      } else if (
        idea.executionId &&
        idea.channel === "website" &&
        process.env.NODE_ENV !== "test"
      ) {
        // Recover targetCollection for ideas created in a Director Command run targeting a specific table (e.g. courses)
        try {
          const db = getDb();
          const recentRuns = await db
            .select({ checkpointState: agentCommandRuns.checkpointState })
            .from(agentCommandRuns)
            .where(eq(agentCommandRuns.workspaceId, params.workspaceId))
            .orderBy(desc(agentCommandRuns.createdAt))
            .limit(10);
          for (const run of recentRuns) {
            const state = (run.checkpointState ?? {}) as {
              targetCollection?: string;
              delegations?: Array<{ executionId?: string }>;
            };
            const matchedExec = state.delegations?.some(
              (d) => d.executionId === idea.executionId,
            );
            if (
              matchedExec &&
              state.targetCollection &&
              isAllowedCmsCollection(state.targetCollection)
            ) {
              ideaTargetCollection = state.targetCollection.toLowerCase();
              break;
            }
          }
        } catch {
          // non-fatal
        }
      }
      ideaContext = `Ý tưởng nguồn: ${idea.title}\nHook gợi ý: ${idea.hook}\nCTA gợi ý: ${idea.cta}\nKhách hàng mục tiêu: ${idea.targetPersona}${idea.rationale ? `\nGhi chú: ${idea.rationale}` : ""}`;
    }

    if (params.input.mode === "manual") {
      if (!params.input.title || params.input.body.trim().length < 20) {
        throw new ValidationError(
          "Chế độ tạo thủ công yêu cầu tiêu đề (>= 3 ký tự) và nội dung (>= 20 ký tự).",
        );
      }

      const created = await this.repo.createContentWithInitialVersion({
        workspaceId: params.workspaceId,
        campaignId: params.input.campaignId ?? null,
        ideaId: params.input.ideaId ?? null,
        title: params.input.title,
        channel: params.input.channel,
        hook: params.input.hook,
        body: params.input.body,
        cta: params.input.cta,
        hashtags: params.input.hashtags,
        seoMeta: params.input.seoMeta,
        createdByType: params.actor.type === "user" ? "user" : "service",
        createdById: actorIdOf(params.actor),
        createdByUserId:
          params.actor.type === "user" ? params.actor.userId : null,
        executionId: null,
      });

      await this.audit({
        workspaceId: params.workspaceId,
        actorType: params.actor.type,
        actorId: actorIdOf(params.actor),
        action: "content.created",
        resourceType: "content_item",
        resourceId: created.item.id,
        correlationId: params.correlationId,
        ipAddress: params.actor.ipAddress,
        metadata: { mode: "manual", channel: created.item.channel },
      });

      return created;
    }

    // AI Content Generation mode
    let writerSlug =
      params.input.channel === "tiktok"
        ? "video-creator"
        : params.input.channel === "landing_page"
          ? "copywriter"
          : params.input.channel === "website"
            ? "website-manager"
            : "content-writer";
    let agent: Awaited<ReturnType<MarketingService["findAgentBySlugOrThrow"]>>;
    try {
      agent = await this.findAgentBySlugOrThrow(params.workspaceId, writerSlug);
    } catch {
      if (writerSlug === "website-manager") {
        writerSlug = "content-writer";
        agent = await this.findAgentBySlugOrThrow(params.workspaceId, writerSlug);
      } else {
        throw new NotFoundError(`Không tìm thấy AI '${writerSlug}' đang hoạt động.`);
      }
    }

    // Pre-flight sleeping / daily-quota check BEFORE fetching heavy CMS/SEO context
    if (process.env.NODE_ENV !== "test") {
      try {
        const liveAgents = await this.agentService.listAgents(params.workspaceId);
        const liveWriter = liveAgents.find((a) => a.id === agent.id);
        if (liveWriter?.status === "sleeping") {
          throw new ValidationError(
            `💤 '${liveWriter.name}' đang ở chế độ ngủ vì model '${liveWriter.modelName}' đã hết lượt dùng hôm nay. Hãy bấm vào '${liveWriter.name}' trong Văn phòng 3D đổi sang model còn lượt rồi bấm "Viết bài trong Studio" lại!`,
          );
        }
      } catch (err) {
        if (err instanceof ValidationError) throw err;
      }
    }

    const promptText =
      params.input.prompt?.trim() ||
      params.input.title?.trim() ||
      ideaContext ||
      "Viết nội dung marketing chất lượng cao tập trung chuyển đổi khách hàng tiềm năng.";

    const isNonBlogCmsRecord = Boolean(
      params.input.channel === "website" &&
        ideaTargetCollection &&
        !["blog_posts", "posts", "news"].includes(ideaTargetCollection),
    );
    const cmsSchemaInfo =
      isNonBlogCmsRecord && process.env.NODE_ENV !== "test"
        ? await inspectWorkspaceWebsiteCmsSchema(
            params.workspaceId,
            ideaTargetCollection,
          )
        : null;

    const seoGuidance = isNonBlogCmsRecord
      ? null
      : await this.generateChannelSeoGuidance({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          channel: params.input.channel,
          seedTopic: params.input.title?.trim() || promptText,
          context: ideaContext || undefined,
          correlationId: params.correlationId,
        });

    const isWebsiteLongform =
      !isNonBlogCmsRecord &&
      (params.input.channel === "website" ||
        params.input.channel === "landing_page");

    const websiteEditorialStandard = isNonBlogCmsRecord
      ? [
          "",
          `--- TẠO BẢN GHI CẤU TRÚC CHO BẢNG WEBSITE "${ideaTargetCollection}" (KHÔNG PHẢI BÀI BLOG) ---`,
          `1. BẮT BUỘC đọc kỹ [BẢNG TRA CỨU KHÓA NGOẠI], [DỮ LIỆU ĐÃ TỒN TẠI TRONG BẢNG "${ideaTargetCollection}"] và 2 bản ghi mẫu JSON thực tế bên dưới.`,
          `2. Xuất 1 bản ghi hoàn chỉnh cho bảng "${ideaTargetCollection}" trong trường "cmsPatch" (JSON chứa ĐÚNG tên từng cột, kiểu dữ liệu, ĐÚNG ID khóa ngoại từ bảng tham chiếu, bỏ qua id/created_at).`,
          `3. CHỐNG BỊA ĐẶT: Chỉ viết đúng thông tin có thật theo nguyên tác/thực tế, TUYỆT ĐỐI KHÔNG bịa tên nhân vật/thực thể giả và KHÔNG tự bịa link ảnh mẫu (đặt imgUrl=null nếu chưa có ảnh thật).`,
          `4. Đặt targetCollection="${ideaTargetCollection}", cmsAction="create". TUYỆT ĐỐI KHÔNG viết bài blog HTML 1.500 từ.`,
          cmsSchemaInfo?.schemaSummary ?? "",
        ]
          .filter(Boolean)
          .join("\n")
      : isWebsiteLongform
        ? [
            "",
            "--- TIÊU CHUẨN BÀI VIẾT WEBSITE SEO CHUYÊN SÂU (BẮT BUỘC) ---",
            "1. ĐỘ DÀI & CHIỀU SÂU: Viết chuyên sâu 1.200–1.800 từ (KHÔNG viết hời hợt 1–2 câu mỗi mục). Mỗi mục H2/H3 phải có phân tích thực tế, lý do, ví dụ minh họa cụ thể và lời khuyên áp dụng ngay.",
            "2. CẤU TRÚC HTML SẠCH: TUYỆT ĐỐI KHÔNG đặt thẻ <h1> trong trường body (vì giao diện Website đã tự render title làm H1 — tránh lỗi 2 thẻ H1). Chỉ dùng <h2>, <h3>, <p>, <ul>/<li>, <strong>, <table>.",
            "3. KHÁCH QUAN & CHUYỂN ĐỔI: Nếu tiêu đề mang tính so sánh/đánh giá/tiêu chí, BẮT BUỘC có 1 bảng so sánh (<table>) khách quan các lựa chọn/mô hình trước khi giới thiệu giải pháp của doanh nghiệp (tránh viết kiểu bài PR mỏng tự khen).",
            "4. FAQ & INTERNAL LINK: BẮT BUỘC có mục 'Câu hỏi thường gặp (FAQ)' gồm 3–5 câu hỏi thực tế của khách hàng, và chèn 2–4 Internal Link thật (<a href=\"...\">anchor tự nhiên</a>) từ danh sách URL gợi ý của SEO Specialist / Sitemap (tuyệt đối không bịa link).",
            "5. SEO META: Điền đủ metaTitle (50–65 ký tự), metaDescription (130–160 ký tự), focusKeyword và slug không dấu nối bằng dấu gạch ngang.",
          ].join("\n")
        : "";

    const writerContext = [
      ideaContext,
      seoGuidance?.promptBlock,
      websiteEditorialStandard,
    ]
      .filter(Boolean)
      .join("\n\n");

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: agent.id,
      input: {
        input:
          writerSlug === "video-creator"
            ? { prompt: promptText, durationSeconds: 45 }
            : {
                prompt: promptText,
                channel: params.input.channel,
                targetAudience: params.input.targetAudience,
              },
        context: writerContext || undefined,
      },
      correlationId: params.correlationId,
    });

    if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
      throw new ValidationError(
        exec.execution.errorMessage ?? "Sinh nội dung bằng AI thất bại.",
      );
    }

    const out = exec.execution.outputPayload as Record<string, unknown>;
    let title = String(out.title ?? params.input.title ?? "Nội dung mới");
    let hook = String(out.hook ?? out.hookFirst3Seconds ?? "");
    let body = String(out.body ?? "");
    // Prevent duplicate <h1> on Website blog pages (template already renders `title` as H1)
    if (isWebsiteLongform && /<h1\b/i.test(body)) {
      body = body.replace(/<h1[^>]*>[\s\S]*?<\/h1>\s*/gi, "").trim();
    }
    const cta = String(out.cta ?? "");
    const hashtags = Array.isArray(out.hashtags)
      ? out.hashtags.map(String)
      : [];

    if (writerSlug === "video-creator" && Array.isArray(out.storyboard)) {
      const scenes = out.storyboard as Array<{
        sceneNumber: number;
        durationSec: number;
        visualShot: string;
        dialogue: string;
        onScreenText?: string;
      }>;
      body = [
        "[TRẠNG THÁI: KỊCH BẢN VIDEO — SCRIPT_ONLY]",
        ...scenes.map(
          (s) =>
            `Cảnh ${s.sceneNumber} (${s.durationSec}s) | Hình ảnh: ${s.visualShot}\nLời thoại: ${s.dialogue}${s.onScreenText ? `\nText màn hình: ${s.onScreenText}` : ""}`,
        ),
        out.caption ? `\nCaption: ${String(out.caption)}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      if (!title) title = "Kịch bản Video TikTok";
      if (!hook) hook = String(out.hookFirst3Seconds ?? "");
    }

    const visualBrief = await this.generateVisualBriefForContent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      channel: params.input.channel,
      title,
      hook,
      body,
      cta,
      correlationId: params.correlationId,
    });

    const rawWriterOut = (exec.execution.outputPayload ?? {}) as Record<
      string,
      unknown
    >;
    const toSeoSlug = (s: string) =>
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[đĐ]/g, "d")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 120);
    const writerMetaTitle =
      typeof rawWriterOut.metaTitle === "string" && rawWriterOut.metaTitle.trim()
        ? rawWriterOut.metaTitle.trim().slice(0, 160)
        : undefined;
    const writerMetaDescription =
      typeof rawWriterOut.metaDescription === "string" &&
      rawWriterOut.metaDescription.trim()
        ? rawWriterOut.metaDescription.trim().slice(0, 320)
        : undefined;
    const writerFocusKw =
      typeof rawWriterOut.focusKeyword === "string" &&
      rawWriterOut.focusKeyword.trim()
        ? rawWriterOut.focusKeyword.trim().slice(0, 120)
        : undefined;
    const writerSeoSlug =
      typeof rawWriterOut.slug === "string" && rawWriterOut.slug.trim()
        ? toSeoSlug(rawWriterOut.slug)
        : undefined;
    const isWebChannel =
      params.input.channel === "website" ||
      params.input.channel === "landing_page";

    let rawCmsPatch =
      rawWriterOut.cmsPatch &&
      typeof rawWriterOut.cmsPatch === "object" &&
      !Array.isArray(rawWriterOut.cmsPatch)
        ? ({ ...(rawWriterOut.cmsPatch as Record<string, unknown>) } as Record<
            string,
            unknown
          >)
        : null;
    if (!rawCmsPatch && isNonBlogCmsRecord && body.trim().startsWith("{")) {
      try {
        const parsedBody = JSON.parse(body.trim()) as unknown;
        if (
          parsedBody &&
          typeof parsedBody === "object" &&
          !Array.isArray(parsedBody)
        ) {
          rawCmsPatch = { ...(parsedBody as Record<string, unknown>) };
        }
      } catch {
        // ignore
      }
    }
    if (rawCmsPatch) {
      delete rawCmsPatch.id;
      delete rawCmsPatch.created_at;
      delete rawCmsPatch.id_author;
    }

    const nonBlogCmsTarget =
      isNonBlogCmsRecord && ideaTargetCollection && cmsSchemaInfo?.integrationId
        ? {
            integrationId: cmsSchemaInfo.integrationId,
            collection: ideaTargetCollection,
            action: "create" as const,
            siteName: cmsSchemaInfo.siteName,
            proposedData: rawCmsPatch ?? {
              title,
              ...(hook ? { summary: hook } : {}),
              description: body,
            },
          }
        : undefined;

    if (isNonBlogCmsRecord && nonBlogCmsTarget?.proposedData) {
      body = JSON.stringify(nonBlogCmsTarget.proposedData, null, 2);
    }

    const mergedSeoMeta = {
      ...(isWebChannel
        ? {
            metaTitle: writerMetaTitle || title.slice(0, 65),
            ...(writerMetaDescription ? { metaDescription: writerMetaDescription } : {}),
            slug: writerSeoSlug || toSeoSlug(title),
          }
        : {}),
      ...(writerFocusKw ? { primaryKeyword: writerFocusKw } : {}),
      ...(seoGuidance
        ? {
            primaryKeyword: seoGuidance.primaryKeyword,
            ...(isWebChannel
              ? {
                  metaTitle: seoGuidance.metaTitle || writerMetaTitle || title.slice(0, 65),
                  metaDescription: seoGuidance.metaDescription || writerMetaDescription || undefined,
                  slug: seoGuidance.slug ? toSeoSlug(seoGuidance.slug) : writerSeoSlug || toSeoSlug(title),
                }
              : {}),
          }
        : {}),
      ...params.input.seoMeta,
      ...(visualBrief ? { visualBrief } : {}),
      ...(nonBlogCmsTarget ? { cmsUpdateTarget: nonBlogCmsTarget } : {}),
    };

    const created = await this.repo.createContentWithInitialVersion({
      workspaceId: params.workspaceId,
      campaignId: params.input.campaignId ?? null,
      ideaId: params.input.ideaId ?? null,
      title,
      channel: params.input.channel,
      hook,
      body,
      cta,
      hashtags,
      seoMeta: mergedSeoMeta,
      createdByType: "agent",
      createdById: agent.id,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
      executionId: exec.execution.id,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "content.generated_ai",
      resourceType: "content_item",
      resourceId: created.item.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: {
        writerSlug,
        seoApplied: Boolean(seoGuidance),
        visualAgentSlug: visualBrief?.agentSlug ?? null,
        channel: created.item.channel,
      },
    });

    return {
      ...created,
      executionId: exec.execution.id,
      seoApplied: Boolean(seoGuidance),
      visualBrief: visualBrief ?? null,
    };
  }

  async createManualVersion(
    actor: UserActor,
    workspaceId: string,
    contentId: string,
    input: CreateContentVersionInput,
    correlationId: string,
  ) {
    const existing = await this.repo.getContentDetail(workspaceId, contentId);
    if (!existing) throw new NotFoundError("Không tìm thấy bài viết.");
    const prevSeoMeta = existing.versions[0]?.seoMeta ?? {};
    const mergedSeoMeta = {
      ...prevSeoMeta,
      ...input.seoMeta,
    };
    const res = await this.repo.appendContentVersion({
      workspaceId,
      contentItemId: contentId,
      title: input.title,
      hook: input.hook,
      body: input.body,
      cta: input.cta,
      hashtags: input.hashtags,
      seoMeta: mergedSeoMeta,
      changeSummary: input.changeSummary,
      createdByType: "user",
      createdById: actor.userId,
      executionId: null,
      incrementRevisionCount: false,
    });
    if (!res) throw new NotFoundError("Không tìm thấy bài viết.");

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "content.version_created",
      resourceType: "content_item",
      resourceId: contentId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { version: res.version.version },
    });

    return res;
  }

  /**
   * Runs independent AI Critic/QA + Deterministic 100-Point Quality Gate.
   * On PASS -> moves content to `pending_approval` and creates an Approval Request.
   * On REVISE -> moves content to `revise`.
   * On BLOCKED -> moves content to `blocked` (cannot bypass hard-blocks).
   */
  async reviewContent(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    contentId: string;
    correlationId: string;
  }) {
    const detail = await this.repo.getContentDetail(
      params.workspaceId,
      params.contentId,
    );
    if (!detail) {
      throw new NotFoundError("Không tìm thấy bài viết để kiểm định.");
    }
    if (["approved", "scheduled", "published"].includes(detail.item.status)) {
      throw new ConflictError(
        `Bài viết đang ở trạng thái '${detail.item.status}'. Tạo phiên bản chỉnh sửa mới trước khi chạy lại Quality Gate.`,
      );
    }

    const latestVersion = detail.versions[0];
    if (!latestVersion) {
      throw new ValidationError("Bài viết chưa có phiên bản nội dung.");
    }

    // Load brand forbidden vocabulary for hard brand-consistency enforcement
    const profile = await this.knowledgeRepo.getBusinessProfile(
      params.workspaceId,
    );
    const forbiddenVocabulary =
      profile.brand?.brandGuidelines?.vocabularyDont ?? [];

    // Run AI Quality Assurance / Critic agent ONLY if actor has `agents:execute` and QA agent is active
    let aiCritique:
      | {
          totalScore: number;
          verdict: "PASS" | "REVISE" | "BLOCKED";
          hasCriticalViolation: boolean;
          strengths: string[];
          issues: Array<{
            severity: "critical" | "high" | "medium" | "low";
            description: string;
            suggestion: string;
          }>;
        }
      | null = null;
    let executionId: string | null = null;

    const canExecuteAiQa = hasPermission(
      params.actorPermissions,
      "agents:execute",
    );
    const qaAgent = canExecuteAiQa
      ? ((await this.agentRepo.findAgentBySlug(
          params.workspaceId,
          "quality-assurance",
        )) ??
        (await this.agentRepo.findAgentBySlug(
          params.workspaceId,
          "content-critic",
        )))
      : null;

    const reviewCmsCol =
      latestVersion.seoMeta?.cmsUpdateTarget?.collection?.trim().toLowerCase() ??
      "";
    const isReviewStructuredCms = Boolean(
      reviewCmsCol && !["blog_posts", "posts", "news"].includes(reviewCmsCol),
    );

    if (qaAgent && qaAgent.status === "active" && !isReviewStructuredCms) {
      const seoMetaLines: string[] = [];
      if (latestVersion.seoMeta?.metaTitle) {
        seoMetaLines.push(
          `Meta Title (${latestVersion.seoMeta.metaTitle.length} ký tự): ${latestVersion.seoMeta.metaTitle}`,
        );
      }
      if (latestVersion.seoMeta?.metaDescription) {
        seoMetaLines.push(
          `Meta Description (${latestVersion.seoMeta.metaDescription.length} ký tự): ${latestVersion.seoMeta.metaDescription}`,
        );
      }
      if (latestVersion.seoMeta?.slug) {
        seoMetaLines.push(`Slug URL: /${latestVersion.seoMeta.slug}`);
      }
      if (latestVersion.seoMeta?.primaryKeyword) {
        seoMetaLines.push(
          `Từ khóa chính: ${latestVersion.seoMeta.primaryKeyword}`,
        );
      }
      const draftContent = [
        `Tiêu đề (H1): ${latestVersion.title}`,
        ...seoMetaLines,
        `Hook: ${latestVersion.hook}`,
        `Nội dung:\n${latestVersion.body}`,
        `CTA: ${latestVersion.cta}`,
      ]
        .join("\n")
        .slice(0, 19_500);

      const websiteBrandPolicyNote = `4. Chính sách ngành hàng Website riêng: Đánh giá dựa trên Hồ sơ Thương hiệu & Từ cấm của chính workspace này. Nếu Website thuộc lĩnh vực giải trí 18+ hợp pháp (VD: hoạt hình/anime 3D 18+) và từ khóa nằm trong tên thương hiệu/thể loại công khai của Website, KHÔNG tự động đánh CRITICAL/BLOCKED chỉ vì nhãn thể loại 18+ của chính Website (vẫn BẮT BUỘC chặn CRITICAL nếu liên quan trẻ vị thành niên, nội dung phi pháp, lừa đảo hoặc từ cấm doanh nghiệp đã khai báo).`;

      const channelQaChecklist =
        detail.item.channel === "facebook"
          ? `CHECKLIST BẮT BUỘC CHO BÀI FACEBOOK FANPAGE:
1. Hook 2 dòng đầu mạnh trước nút "Xem thêm", đoạn văn ngắn 2-3 dòng dễ đọc trên điện thoại.
2. TUYỆT ĐỐI KHÔNG viết kiểu phân cảnh video (Cảnh 1 / Góc quay).
3. PHẢI có khối Thông tin liên hệ cuối bài gồm Website (${profile.brand?.websiteUrl ?? "theo Hồ sơ DN"}), Hotline/Zalo hoặc Địa chỉ (đối chiếu Hồ sơ DN & bài đăng cũ trong Kho tri thức; nếu thiếu hãy đánh dấu lỗi severity="high" và yêu cầu bổ sung chính xác!).
4. CTA khuyến khích bình luận/inbox tự nhiên, 3-5 hashtag sát ngành.`
          : detail.item.channel === "website" ||
              detail.item.channel === "landing_page"
            ? `CHECKLIST BẮT BUỘC CHO BÀI WEBSITE SEO:
1. Cấu trúc Heading H1/H2/H3 rõ ràng, giải đáp trọn vẹn Search Intent theo chuẩn Google Helpful Content / E-E-A-T.
2. Không lẫn kịch bản video, không nhồi nhét từ khóa, có dẫn chứng/ví dụ thực tế + Internal Link/CTA phù hợp đúng mục tiêu ngành hàng của Website (xem ngay / mua ngay / đăng ký / tải về / liên hệ theo Hồ sơ DN).
3. Đúng thông tin sản phẩm, dịch vụ, nội dung, chính sách và tên miền website (${profile.brand?.websiteUrl ?? "theo Hồ sơ DN"}).
${websiteBrandPolicyNote}`
            : `CHECKLIST BẮT BUỘC CHO VIDEO TIKTOK / REELS 9:16:
1. Hook 3 giây đầu cực ngắn gọn (10-20 từ), chạm đúng nỗi đau hoặc tò mò ngay lập tức.
2. Chia 4-6 phân cảnh rõ góc quay, lời thoại nói tự nhiên ra miệng được, chữ nổi CapCut ngắn gọn.
3. CTA rõ ràng (về Bio / bình luận / inbox) + 3-5 hashtag đúng tệp.`;

      const exec = await this.agentService.executeAgent({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        agentId: qaAgent.id,
        input: {
          input: {
            prompt: `Đánh giá Quality Gate 100 điểm cho bài viết kênh ${detail.item.channel.toUpperCase()}.\n${channelQaChecklist}`,
            draftContent,
          },
        },
        correlationId: params.correlationId,
      });

      executionId = exec.execution.id;
      if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
        // Fail closed: do NOT silently pass a draft when active AI QA failed
        throw new ValidationError(
          exec.execution.errorMessage ??
            "AI Quality Assurance/Critic thực thi thất bại. Không thể hoàn tất kiểm định.",
        );
      }

      const out = exec.execution.outputPayload as {
        totalScore: number;
        verdict: "PASS" | "REVISE" | "BLOCKED";
        hasCriticalViolation?: boolean;
        strengths?: string[];
        issues?: Array<{
          severity: "critical" | "high" | "medium" | "low";
          description: string;
          suggestion: string;
        }>;
      };
      aiCritique = {
        totalScore: out.totalScore,
        verdict: out.verdict,
        hasCriticalViolation: Boolean(out.hasCriticalViolation),
        strengths: out.strengths ?? [],
        issues: out.issues ?? [],
      };
    }

    const evaluation = evaluateContentQualityGate({
      channel: detail.item.channel,
      title: latestVersion.title,
      hook: latestVersion.hook,
      body: latestVersion.body,
      cta: latestVersion.cta,
      hashtags: latestVersion.hashtags,
      seoMeta: latestVersion.seoMeta,
      brandWebsiteUrl: profile.brand?.websiteUrl ?? null,
      forbiddenVocabulary,
      aiCritique,
    });

    const nextStatus =
      evaluation.finalDecision === "PASS"
        ? "pending_approval"
        : evaluation.finalDecision === "BLOCKED"
          ? "blocked"
          : detail.item.revisionCount >= detail.item.maxRevisions
            ? "needs_manual_review"
            : "revise";

    const persisted = await this.repo.recordReviewAndUpdateStatus({
      workspaceId: params.workspaceId,
      contentItemId: detail.item.id,
      contentVersion: latestVersion.version,
      reviewerType: qaAgent && qaAgent.status === "active" ? "qa_agent" : "quality_gate",
      reviewerId:
        qaAgent && qaAgent.status === "active"
          ? qaAgent.id
          : "deterministic_quality_gate",
      totalScore: evaluation.totalScore,
      criteriaScores: evaluation.criteriaScores,
      strengths: evaluation.strengths,
      issues: evaluation.issues,
      hasCriticalViolation: evaluation.hasCriticalViolation,
      finalDecision: evaluation.finalDecision,
      nextStatus,
      executionId,
      createPendingApproval: evaluation.finalDecision === "PASS",
      requestedByType: params.actor.type,
      requestedById: actorIdOf(params.actor),
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "content.reviewed",
      resourceType: "content_item",
      resourceId: detail.item.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
      metadata: {
        version: latestVersion.version,
        totalScore: evaluation.totalScore,
        finalDecision: evaluation.finalDecision,
        nextStatus,
      },
    });

    return persisted;
  }

  /**
   * Bounded Revision Loop (max 5 cycles -> escalates to NEEDS_MANUAL_REVIEW).
   * Feeds latest Critic/QA issues back to the Writer Agent, creates a new version, and re-runs Quality Gate.
   */
  async reviseContent(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    contentId: string;
    correlationId: string;
  }) {
    const detail = await this.repo.getContentDetail(
      params.workspaceId,
      params.contentId,
    );
    if (!detail) {
      throw new NotFoundError("Không tìm thấy bài viết để chỉnh sửa.");
    }

    if (
      !["draft", "revise", "blocked", "rejected", "pending_approval"].includes(
        detail.item.status,
      )
    ) {
      throw new ConflictError(
        `Không thể chạy AI chỉnh sửa cho bài viết ở trạng thái '${detail.item.status}'.`,
      );
    }

    if (detail.item.revisionCount >= detail.item.maxRevisions) {
      if (detail.item.status !== "revise") {
        throw new ConflictError(
          `Bài viết ở trạng thái '${detail.item.status}' đã đạt giới hạn ${detail.item.maxRevisions} vòng tự chỉnh sửa. Vui lòng biên tập thủ công rồi chạy lại Quality Gate.`,
        );
      }
      const escalated = await this.repo.markNeedsManualReview(
        params.workspaceId,
        detail.item.id,
      );
      await this.audit({
        workspaceId: params.workspaceId,
        actorType: params.actor.type,
        actorId: actorIdOf(params.actor),
        action: "content.escalated_manual_review",
        resourceType: "content_item",
        resourceId: detail.item.id,
        correlationId: params.correlationId,
        ipAddress: params.actor.ipAddress,
        metadata: {
          revisionCount: detail.item.revisionCount,
          maxRevisions: detail.item.maxRevisions,
        },
      });
      return {
        escalatedToManualReview: true,
        item: escalated,
        version: detail.versions[0] ?? null,
        review: detail.reviews[0] ?? null,
      };
    }

    const latestVersion = detail.versions[0];
    if (!latestVersion) {
      throw new ValidationError("Bài viết chưa có phiên bản để chỉnh sửa.");
    }

    const latestReview = detail.reviews[0];
    const feedbackLines =
      latestReview && latestReview.issues.length > 0
        ? latestReview.issues
            .map(
              (iss, idx) =>
                `${idx + 1}. [${iss.severity.toUpperCase()}] ${iss.description} -> Cách sửa: ${iss.suggestion}`,
            )
            .join("\n")
        : "Cải thiện độ rõ ràng của Hook, chiều sâu giá trị thực tế và lời kêu gọi hành động CTA.";

    const writerSlug =
      detail.item.channel === "landing_page"
        ? "copywriter"
        : detail.item.channel === "tiktok"
          ? "video-creator"
          : detail.item.channel === "website"
            ? "website-manager"
            : "content-writer";
    const writer = await this.findAgentBySlugOrThrow(
      params.workspaceId,
      writerSlug,
    );

    const seoMetaSummary =
      latestVersion.seoMeta && Object.keys(latestVersion.seoMeta).length > 0
        ? `SEO Meta hiện tại: ${JSON.stringify({
            primaryKeyword: latestVersion.seoMeta.primaryKeyword,
            metaTitle: latestVersion.seoMeta.metaTitle,
            metaDescription: latestVersion.seoMeta.metaDescription,
            slug: latestVersion.seoMeta.slug,
          })}`
        : "";

    const revisionContext = [
      `--- BẢN HIỆN TẠI (v${latestVersion.version}) ---`,
      `Hook: ${latestVersion.hook}`,
      ...(seoMetaSummary ? [seoMetaSummary] : []),
      `Body:\n${latestVersion.body.slice(0, 8_200)}`,
      `CTA: ${latestVersion.cta}`,
      "",
      "--- YÊU CẦU CHỈNH SỬA TỪ CRITIC / QA ---",
      feedbackLines,
    ]
      .join("\n")
      .slice(0, 11_500);

    const existingCmsTarget = latestVersion.seoMeta?.cmsUpdateTarget;
    const reviseCmsCol = existingCmsTarget?.collection?.trim().toLowerCase() ?? "";
    const isReviseStructuredCms = Boolean(
      reviseCmsCol && !["blog_posts", "posts", "news"].includes(reviseCmsCol),
    );

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: writer.id,
      input: {
        input: {
          prompt: isReviseStructuredCms
            ? `ĐÂY KHÔNG PHẢI BÀI BLOG HTML. Hãy chỉnh sửa bản ghi JSON của bảng Website "${reviseCmsCol}" cho "${latestVersion.title}" (vòng chỉnh sửa #${detail.item.revisionCount + 1}) theo phản hồi QA. BẮT BUỘC xuất lại toàn bộ bản ghi JSON đã cập nhật đúng các cột của bảng "${reviseCmsCol}" trong trường "cmsPatch" (và đặt body là chuỗi JSON đó), TUYỆT ĐỐI KHÔNG viết thành bài blog <h2>/<p>.`
            : `Chỉnh sửa bài viết "${latestVersion.title}" (vòng chỉnh sửa #${detail.item.revisionCount + 1}) để khắc phục toàn bộ phản hồi từ Quality Gate.`,
          channel: detail.item.channel,
        },
        context: revisionContext,
      },
      correlationId: params.correlationId,
    });

    if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
      throw new ValidationError(
        exec.execution.errorMessage ?? "AI chỉnh sửa nội dung thất bại.",
      );
    }

    const out = exec.execution.outputPayload as Record<string, unknown>;
    let revisedProposedData: Record<string, unknown> | undefined;
    if (isReviseStructuredCms && existingCmsTarget) {
      if (
        out.cmsPatch &&
        typeof out.cmsPatch === "object" &&
        !Array.isArray(out.cmsPatch)
      ) {
        revisedProposedData = {
          ...(existingCmsTarget.proposedData ?? {}),
          ...(out.cmsPatch as Record<string, unknown>),
        };
      } else if (
        typeof out.body === "string" &&
        out.body.trim().startsWith("{")
      ) {
        try {
          const parsedBody = JSON.parse(out.body.trim()) as unknown;
          if (
            parsedBody &&
            typeof parsedBody === "object" &&
            !Array.isArray(parsedBody)
          ) {
            revisedProposedData = {
              ...(existingCmsTarget.proposedData ?? {}),
              ...(parsedBody as Record<string, unknown>),
            };
          }
        } catch {
          // keep previous proposedData
        }
      }
      if (revisedProposedData) {
        delete revisedProposedData.id;
        delete revisedProposedData.created_at;
        delete revisedProposedData.id_author;
      }
    }

    const updatedSeoMeta = {
      ...latestVersion.seoMeta,
      ...(typeof out.metaTitle === "string" && out.metaTitle.trim()
        ? { metaTitle: out.metaTitle.trim().slice(0, 160) }
        : {}),
      ...(typeof out.metaDescription === "string" && out.metaDescription.trim()
        ? { metaDescription: out.metaDescription.trim().slice(0, 320) }
        : {}),
      ...(typeof out.focusKeyword === "string" && out.focusKeyword.trim()
        ? { primaryKeyword: out.focusKeyword.trim().slice(0, 120) }
        : {}),
      ...(typeof out.slug === "string" && out.slug.trim()
        ? { slug: out.slug.trim().slice(0, 200) }
        : {}),
      ...(isReviseStructuredCms && existingCmsTarget && revisedProposedData
        ? {
            cmsUpdateTarget: {
              ...existingCmsTarget,
              proposedData: revisedProposedData,
            },
          }
        : {}),
    };
    const nextBody =
      isReviseStructuredCms && existingCmsTarget
        ? JSON.stringify(
            revisedProposedData ?? existingCmsTarget.proposedData ?? {},
            null,
            2,
          )
        : String(out.body ?? latestVersion.body);

    const updated = await this.repo.appendContentVersion({
      workspaceId: params.workspaceId,
      contentItemId: detail.item.id,
      title: String(out.title ?? latestVersion.title),
      hook: String(out.hook ?? out.hookFirst3Seconds ?? latestVersion.hook),
      body: nextBody,
      cta: String(out.cta ?? latestVersion.cta),
      hashtags: Array.isArray(out.hashtags)
        ? out.hashtags.map(String)
        : latestVersion.hashtags,
      seoMeta: updatedSeoMeta,
      changeSummary: `AI tự chỉnh sửa vòng #${detail.item.revisionCount + 1} theo phản hồi Critic/QA`,
      createdByType: "agent",
      createdById: writer.id,
      executionId: exec.execution.id,
      incrementRevisionCount: true,
    });

    if (!updated) {
      throw new NotFoundError("Không tìm thấy bài viết sau khi chỉnh sửa.");
    }

    // Automatically re-evaluate through Quality Gate after revision
    const reReview = await this.reviewContent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      contentId: detail.item.id,
      correlationId: params.correlationId,
    });

    return {
      escalatedToManualReview: reReview.item.status === "needs_manual_review",
      item: reReview.item,
      version: updated.version,
      review: reReview.review,
    };
  }

  async decideApproval(
    actor: UserActor,
    workspaceId: string,
    contentId: string,
    input: ApprovalDecisionInput,
    correlationId: string,
  ) {
    const detail = await this.repo.getContentDetail(workspaceId, contentId);
    if (!detail) {
      throw new NotFoundError("Không tìm thấy bài viết cần phê duyệt.");
    }

    if (input.decision === "approve") {
      if (detail.item.status === "blocked") {
        throw new ConflictError(
          "Không thể phê duyệt bài viết đang bị chặn (BLOCKED) do vi phạm nghiêm trọng. Hãy chỉnh sửa và kiểm định lại.",
        );
      }
      if (detail.item.status !== "pending_approval") {
        throw new ConflictError(
          `Bài viết ở trạng thái '${detail.item.status}' chưa đạt Quality Gate (PASS). Hãy chỉnh sửa và chạy Kiểm định đạt >= 85 điểm trước khi phê duyệt.`,
        );
      }
    }

    const result = await this.repo.decideContentApproval({
      workspaceId,
      contentItemId: detail.item.id,
      contentVersion: detail.item.currentVersion,
      decision: input.decision,
      decidedByUserId: actor.userId,
      note: input.note,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action:
        input.decision === "approve"
          ? "content.approved"
          : "content.rejected",
      resourceType: "content_item",
      resourceId: detail.item.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        version: detail.item.currentVersion,
        note: input.note,
      },
    });

    return result;
  }

  // --- Content Calendar (Only Approved Versions!) ---
  async listCalendar(workspaceId: string) {
    return this.repo.listCalendar(workspaceId);
  }

  async scheduleContent(
    actor: UserActor,
    workspaceId: string,
    input: ScheduleCalendarInput,
    correlationId: string,
  ) {
    const detail = await this.repo.getContentDetail(
      workspaceId,
      input.contentItemId,
    );
    if (!detail) {
      throw new NotFoundError("Không tìm thấy bài viết để lên lịch.");
    }

    if (
      (detail.item.status !== "approved" && detail.item.status !== "scheduled") ||
      detail.item.approvedVersion === null ||
      detail.item.approvedVersion !== detail.item.currentVersion
    ) {
      throw new ConflictError(
        "Chỉ được phép lên lịch xuất bản cho phiên bản mới nhất đã được con người phê duyệt (APPROVED).",
      );
    }

    const entry = await this.repo.scheduleContent({
      workspaceId,
      contentItemId: detail.item.id,
      approvedVersion: detail.item.approvedVersion,
      channel: detail.item.channel,
      scheduledFor: new Date(input.scheduledFor),
      timezone: input.timezone,
      notes: input.notes,
      createdByUserId: actor.userId,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "content_calendar.scheduled",
      resourceType: "content_calendar",
      resourceId: entry.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        contentItemId: detail.item.id,
        approvedVersion: detail.item.approvedVersion,
        scheduledFor: input.scheduledFor,
      },
    });

    return entry;
  }

  async cancelCalendarEntry(
    actor: UserActor,
    workspaceId: string,
    entryId: string,
    correlationId: string,
  ) {
    const cancelled = await this.repo.cancelCalendarEntry(workspaceId, entryId);
    if (!cancelled) throw new NotFoundError("Không tìm thấy lịch đăng bài.");
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "content_calendar.cancelled",
      resourceType: "content_calendar",
      resourceId: entryId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
    return cancelled;
  }

  // --- SEO Center ---
  async listSeoKeywords(workspaceId: string) {
    return this.repo.listSeoKeywords(workspaceId);
  }

  async createSeoKeyword(
    actor: UserActor,
    workspaceId: string,
    input: CreateSeoKeywordInput,
    correlationId: string,
  ) {
    let safeTargetUrl: string | null = null;
    if (input.targetUrl && input.targetUrl.trim()) {
      const trimmed = input.targetUrl.trim();
      // Only allow strictly single-leading-slash relative paths without bypassing SSRF on protocol-relative `//...`
      safeTargetUrl = /^\/(?!\/)[^\s\\]*$/.test(trimmed)
        ? trimmed
        : assertSafeOutboundUrl(trimmed).toString();
    }

    const keyword = await this.repo.createSeoKeyword({
      workspaceId,
      keyword: input.keyword.toLowerCase(),
      searchIntent: input.searchIntent,
      topicCluster: input.topicCluster,
      priority: input.priority,
      targetUrl: safeTargetUrl,
      notes: input.notes,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "seo_keyword.created",
      resourceType: "seo_keyword",
      resourceId: keyword.id,
      correlationId,
      ipAddress: actor.ipAddress,
    });

    return keyword;
  }

  async deleteSeoKeyword(
    actor: UserActor,
    workspaceId: string,
    keywordId: string,
    correlationId: string,
  ) {
    const ok = await this.repo.deleteSeoKeyword(workspaceId, keywordId);
    if (!ok) throw new NotFoundError("Không tìm thấy từ khóa SEO.");
    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "seo_keyword.deleted",
      resourceType: "seo_keyword",
      resourceId: keywordId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
  }

  async listSeoBriefs(workspaceId: string) {
    return this.repo.listSeoBriefs(workspaceId);
  }

  async generateSeoBrief(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    input: GenerateSeoBriefInput;
    correlationId: string;
  }) {
    if (params.input.keywordId) {
      const kw = await this.repo.findSeoKeywordById(
        params.workspaceId,
        params.input.keywordId,
      );
      if (!kw) {
        throw new ValidationError("Từ khóa SEO không tồn tại trong workspace này.");
      }
    }

    const agent = await this.findAgentBySlugOrThrow(
      params.workspaceId,
      "seo-specialist",
    );

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: agent.id,
      input: {
        input: {
          prompt: `Lập SEO Content Brief chi tiết cho từ khóa chính: "${params.input.seedKeyword}"`,
          seedKeyword: params.input.seedKeyword,
        },
        context: params.input.context,
      },
      correlationId: params.correlationId,
    });

    if (exec.execution.status !== "completed" || !exec.execution.outputPayload) {
      throw new ValidationError(
        exec.execution.errorMessage ?? "AI SEO Specialist thực thi thất bại.",
      );
    }

    const out = exec.execution.outputPayload as {
      primaryKeyword?: string;
      searchIntent?: string;
      secondaryKeywords?: string[];
      topicCluster?: string;
      metaTitle?: string;
      metaDescription?: string;
      slug?: string;
      headingStructure?: string[];
      internalLinkSuggestions?: string[];
      technicalRecommendations?: string[];
    };

    const brief = await this.repo.createSeoBrief({
      workspaceId: params.workspaceId,
      keywordId: params.input.keywordId ?? null,
      primaryKeyword: out.primaryKeyword ?? params.input.seedKeyword,
      searchIntent: out.searchIntent ?? "commercial",
      secondaryKeywords: out.secondaryKeywords ?? [],
      topicCluster: out.topicCluster ?? "",
      metaTitle: out.metaTitle ?? params.input.seedKeyword,
      metaDescription: out.metaDescription ?? "",
      slug: out.slug ?? slugify(params.input.seedKeyword),
      headingStructure: out.headingStructure ?? [],
      internalLinkSuggestions: out.internalLinkSuggestions ?? [],
      technicalRecommendations: out.technicalRecommendations ?? [],
      executionId: exec.execution.id,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type,
      actorId: actorIdOf(params.actor),
      action: "seo_brief.generated",
      resourceType: "seo_content_brief",
      resourceId: brief.id,
      correlationId: params.correlationId,
      ipAddress: params.actor.ipAddress,
    });

    return { brief, executionId: exec.execution.id };
  }

  async getOverviewMetrics(workspaceId: string) {
    return this.repo.getMarketingOverviewMetrics(workspaceId);
  }
}

export function createMarketingService(): MarketingService {
  const knowledgeRepo = new KnowledgeRepository();
  const knowledgeService = new KnowledgeService(knowledgeRepo);
  const agentRepo = new AgentRepository();
  const agentService = new AgentService(
    agentRepo,
    undefined,
    undefined,
    undefined,
    knowledgeRepo,
    knowledgeService,
  );
  return new MarketingService(
    new MarketingRepository(),
    agentRepo,
    agentService,
    knowledgeRepo,
  );
}
