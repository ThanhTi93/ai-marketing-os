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
import { slugify } from "@/lib/utils";
import { AgentRepository } from "@/modules/agents/repository";
import { AgentService } from "@/modules/agents/service";
import { normalizeVietnameseText } from "@/modules/knowledge/chunker";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import { KnowledgeService } from "@/modules/knowledge/service";
import type { RequestActor, UserActor } from "@/types/auth";
import { MarketingRepository } from "./repository";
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
    if (params.input.ideaId) {
      const idea = await this.repo.findIdeaById(
        params.workspaceId,
        params.input.ideaId,
      );
      if (!idea) {
        throw new ValidationError("Ý tưởng không tồn tại trong workspace này.");
      }
      ideaContext = `Ý tưởng nguồn: ${idea.title}\nHook gợi ý: ${idea.hook}\nCTA gợi ý: ${idea.cta}\nKhách hàng mục tiêu: ${idea.targetPersona}`;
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
    const writerSlug =
      params.input.channel === "tiktok"
        ? "video-creator"
        : params.input.channel === "landing_page"
          ? "copywriter"
          : "content-writer";
    const agent = await this.findAgentBySlugOrThrow(
      params.workspaceId,
      writerSlug,
    );

    const promptText =
      params.input.prompt?.trim() ||
      params.input.title?.trim() ||
      ideaContext ||
      "Viết nội dung marketing chất lượng cao tập trung chuyển đổi khách hàng tiềm năng.";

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
        context: ideaContext || undefined,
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
      seoMeta: params.input.seoMeta,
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
      metadata: { writerSlug, channel: created.item.channel },
    });

    return { ...created, executionId: exec.execution.id };
  }

  async createManualVersion(
    actor: UserActor,
    workspaceId: string,
    contentId: string,
    input: CreateContentVersionInput,
    correlationId: string,
  ) {
    const res = await this.repo.appendContentVersion({
      workspaceId,
      contentItemId: contentId,
      title: input.title,
      hook: input.hook,
      body: input.body,
      cta: input.cta,
      hashtags: input.hashtags,
      seoMeta: input.seoMeta,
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

    if (qaAgent && qaAgent.status === "active") {
      const draftContent = [
        `Tiêu đề: ${latestVersion.title}`,
        `Hook: ${latestVersion.hook}`,
        `Nội dung:\n${latestVersion.body}`,
        `CTA: ${latestVersion.cta}`,
      ]
        .join("\n")
        .slice(0, 19_500);

      const exec = await this.agentService.executeAgent({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        agentId: qaAgent.id,
        input: {
          input: {
            prompt: `Đánh giá Quality Gate 100 điểm cho bài viết kênh ${detail.item.channel}`,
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
      !["draft", "revise", "blocked", "rejected"].includes(detail.item.status)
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
      detail.item.channel === "landing_page" ? "copywriter" : "content-writer";
    const writer = await this.findAgentBySlugOrThrow(
      params.workspaceId,
      writerSlug,
    );

    const revisionContext = [
      `--- BẢN HIỆN TẠI (v${latestVersion.version}) ---`,
      `Hook: ${latestVersion.hook}`,
      `Body:\n${latestVersion.body.slice(0, 8_500)}`,
      `CTA: ${latestVersion.cta}`,
      "",
      "--- YÊU CẦU CHỈNH SỬA TỪ CRITIC / QA ---",
      feedbackLines,
    ]
      .join("\n")
      .slice(0, 11_500);

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: writer.id,
      input: {
        input: {
          prompt: `Chỉnh sửa bài viết "${latestVersion.title}" (vòng chỉnh sửa #${detail.item.revisionCount + 1}) để khắc phục toàn bộ phản hồi từ Quality Gate.`,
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
    const updated = await this.repo.appendContentVersion({
      workspaceId: params.workspaceId,
      contentItemId: detail.item.id,
      title: String(out.title ?? latestVersion.title),
      hook: String(out.hook ?? latestVersion.hook),
      body: String(out.body ?? latestVersion.body),
      cta: String(out.cta ?? latestVersion.cta),
      hashtags: Array.isArray(out.hashtags)
        ? out.hashtags.map(String)
        : latestVersion.hashtags,
      seoMeta: latestVersion.seoMeta,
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
