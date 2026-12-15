import "server-only";
import crypto from "crypto";
import { crmGuidanceOutputSchema } from "@/config/agent-schemas";
import { hasPermission } from "@/config/permissions";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { AgentRepository } from "@/modules/agents/repository";
import { AgentService } from "@/modules/agents/service";
import type { RequestActor } from "@/types/auth";
import {
  CrmRepository,
  type ConversationMessageRow,
  type ConversationRow,
  type LeadActivityRow,
  type LeadOverviewMetrics,
  type LeadRow,
  type LeadStatusHistoryRow,
} from "./repository";
import type {
  ConversationMessageActionInput,
  CreateActivityInput,
  CreateConversationInput,
  CreateLeadInput,
  LeadStage,
  QualificationTier,
  QualifyLeadInput,
  SuggestReplyInput,
  UpdateLeadInput,
} from "./schemas";
import {
  computeDeterministicLeadScore,
  detectHumanHandoffTrigger,
  normalizeEmail,
  normalizePhone,
  scoreToQualificationTier,
} from "./scoring";

function actorIdOf(actor: RequestActor): string {
  return actor.type === "user" ? actor.userId : actor.serviceAccountId;
}

function assertHumanActor(actor: RequestActor, message: string): string {
  if (actor.type !== "user") {
    throw new ForbiddenError(message);
  }
  return actor.userId;
}

function cleanOptionalString(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface LeadDetailDto {
  lead: LeadRow;
  activities: LeadActivityRow[];
  statusHistory: LeadStatusHistoryRow[];
  conversations: Array<ConversationRow & { messages: ConversationMessageRow[] }>;
}

export class CrmService {
  constructor(
    private readonly repo: CrmRepository = new CrmRepository(),
    private readonly agentRepo: AgentRepository = new AgentRepository(),
    private readonly agentService: AgentService = new AgentService(),
    private readonly audit: typeof recordAuditLog = recordAuditLog,
  ) {}

  async getOverviewMetrics(workspaceId: string): Promise<LeadOverviewMetrics> {
    return this.repo.getOverviewMetrics(workspaceId);
  }

  async listLeads(
    workspaceId: string,
    filters?: {
      stage?: LeadStage;
      tier?: QualificationTier;
      handoffOnly?: boolean;
      search?: string;
    },
  ): Promise<{ leads: LeadRow[]; metrics: LeadOverviewMetrics }> {
    const [items, metrics] = await Promise.all([
      this.repo.listLeads(workspaceId, filters),
      this.repo.getOverviewMetrics(workspaceId),
    ]);
    return { leads: items, metrics };
  }

  async getLeadDetail(
    workspaceId: string,
    leadId: string,
  ): Promise<LeadDetailDto> {
    const lead = await this.repo.findLeadById(workspaceId, leadId);
    if (!lead) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }

    const [activities, statusHistory, convs] = await Promise.all([
      this.repo.listActivities(workspaceId, leadId),
      this.repo.listStatusHistory(workspaceId, leadId),
      this.repo.listConversationsForLead(workspaceId, leadId),
    ]);

    return {
      lead,
      activities,
      statusHistory,
      conversations: convs,
    };
  }

  async createLead(params: {
    actor: RequestActor;
    workspaceId: string;
    input: CreateLeadInput;
    correlationId: string;
  }): Promise<{ lead: LeadRow; scoreBreakdown: ReturnType<typeof computeDeterministicLeadScore> }> {
    const email = cleanOptionalString(params.input.email);
    const phone = cleanOptionalString(params.input.phone);
    const company = cleanOptionalString(params.input.company);
    const budgetRange = cleanOptionalString(params.input.budgetRange);
    const needSummary = cleanOptionalString(params.input.needSummary);
    const timeline = cleanOptionalString(params.input.timeline);

    const emailNormalized = normalizeEmail(email);
    const phoneNormalized = normalizePhone(phone);

    if (params.input.campaignId) {
      const validCampaign = await this.repo.campaignExistsInWorkspace(
        params.workspaceId,
        params.input.campaignId,
      );
      if (!validCampaign) {
        throw new NotFoundError(
          "Chiến dịch liên kết không tồn tại trong workspace này.",
        );
      }
    }

    if (!params.input.allowDuplicate && (emailNormalized || phoneNormalized)) {
      const duplicate = await this.repo.findDuplicateLead(
        params.workspaceId,
        emailNormalized,
        phoneNormalized,
      );
      if (duplicate) {
        throw new ConflictError(
          `Khách hàng tiềm năng trùng lặp đã tồn tại (${duplicate.fullName} — giai đoạn ${duplicate.stage}).`,
        );
      }
    }

    const scored = computeDeterministicLeadScore({
      email,
      phone,
      company,
      needSummary,
      budgetRange,
      estimatedValueVnd: params.input.estimatedValueVnd,
      timeline,
    });

    const leadId = crypto.randomUUID();
    const userId = params.actor.type === "user" ? params.actor.userId : null;

    const lead = await this.repo.createLeadWithInitialHistory({
      lead: {
        id: leadId,
        workspaceId: params.workspaceId,
        fullName: params.input.fullName,
        email,
        emailNormalized,
        phone,
        phoneNormalized,
        company,
        source: params.input.source,
        campaignId: params.input.campaignId ?? null,
        stage: "new",
        score: scored.score,
        qualificationTier: scored.qualificationTier,
        estimatedValueVnd: params.input.estimatedValueVnd,
        budgetRange,
        needSummary,
        timeline,
        identifiedNeeds: scored.identifiedNeeds,
        tags: params.input.tags,
        requiresHumanHandoff: scored.requiresHumanHandoff,
        handoffReason: scored.handoffReason,
        createdByUserId: userId,
      },
      history: {
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        leadId,
        fromStage: null,
        toStage: "new",
        reason: `Tiếp nhận mới từ nguồn ${params.input.source}`,
        changedByUserId: userId,
      },
      activity: {
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        leadId,
        activityType: scored.requiresHumanHandoff ? "handoff" : "note",
        title: scored.requiresHumanHandoff
          ? "Tiếp nhận Lead mới — Cần chuyển giao con người"
          : "Tiếp nhận Lead mới & chấm điểm sơ bộ",
        body: scored.requiresHumanHandoff
          ? `Điểm sơ bộ: ${scored.score}/100 (${scored.qualificationTier}). ${scored.handoffReason ?? ""}`
          : `Điểm sơ bộ: ${scored.score}/100 (${scored.qualificationTier}).`,
        metadata: { breakdown: scored.breakdown },
        actorType: params.actor.type === "user" ? "user" : "system",
        actorId: actorIdOf(params.actor),
      },
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "crm.lead_created",
      resourceType: "lead",
      resourceId: lead.id,
      correlationId: params.correlationId,
      metadata: {
        source: lead.source,
        score: lead.score,
        qualificationTier: lead.qualificationTier,
        requiresHumanHandoff: lead.requiresHumanHandoff,
      },
    });

    return { lead, scoreBreakdown: scored };
  }

  async updateLead(params: {
    actor: RequestActor;
    workspaceId: string;
    leadId: string;
    input: UpdateLeadInput;
    correlationId: string;
  }): Promise<LeadRow> {
    const existing = await this.repo.findLeadById(
      params.workspaceId,
      params.leadId,
    );
    if (!existing) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }

    const patch: Partial<typeof existing> = {};
    if (params.input.fullName !== undefined) patch.fullName = params.input.fullName;
    if (params.input.email !== undefined) {
      const email = cleanOptionalString(params.input.email);
      patch.email = email;
      patch.emailNormalized = normalizeEmail(email);
    }
    if (params.input.phone !== undefined) {
      const phone = cleanOptionalString(params.input.phone);
      patch.phone = phone;
      patch.phoneNormalized = normalizePhone(phone);
    }
    if (params.input.company !== undefined) {
      patch.company = cleanOptionalString(params.input.company);
    }
    if (params.input.source !== undefined) patch.source = params.input.source;
    if (params.input.estimatedValueVnd !== undefined) {
      patch.estimatedValueVnd = params.input.estimatedValueVnd;
    }
    if (params.input.budgetRange !== undefined) {
      patch.budgetRange = cleanOptionalString(params.input.budgetRange);
    }
    if (params.input.needSummary !== undefined) {
      patch.needSummary = cleanOptionalString(params.input.needSummary);
    }
    if (params.input.timeline !== undefined) {
      patch.timeline = cleanOptionalString(params.input.timeline);
    }
    if (params.input.tags !== undefined) patch.tags = params.input.tags;
    if (params.input.assignedToUserId !== undefined) {
      if (params.input.assignedToUserId !== null) {
        const isMember = await this.repo.isWorkspaceMember(
          params.workspaceId,
          params.input.assignedToUserId,
        );
        if (!isMember) {
          throw new ValidationError(
            "Người phụ trách phải là thành viên đang hoạt động của workspace.",
          );
        }
      }
      patch.assignedToUserId = params.input.assignedToUserId;
    }
    if (params.input.lostReason !== undefined) {
      patch.lostReason = cleanOptionalString(params.input.lostReason);
    }

    const stageChanged =
      params.input.stage !== undefined && params.input.stage !== existing.stage;
    if (stageChanged && params.input.stage) {
      patch.stage = params.input.stage;
      if (params.input.stage === "contacted") {
        patch.lastContactedAt = new Date();
      }
    }

    if (params.input.resolveHandoff) {
      assertHumanActor(
        params.actor,
        "Chỉ nhân sự (phiên đăng nhập người dùng) mới có quyền xác nhận hoàn tất bàn giao.",
      );
      patch.requiresHumanHandoff = false;
      patch.handoffResolvedAt = new Date();
    }

    const updated = await this.repo.updateLead(
      params.workspaceId,
      params.leadId,
      patch,
    );
    if (!updated) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }

    const userId = params.actor.type === "user" ? params.actor.userId : null;

    if (stageChanged && params.input.stage) {
      await this.repo.insertStatusHistory({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        leadId: params.leadId,
        fromStage: existing.stage,
        toStage: params.input.stage,
        reason:
          cleanOptionalString(params.input.stageReason) ??
          cleanOptionalString(params.input.lostReason) ??
          null,
        changedByUserId: userId,
      });

      await this.repo.insertActivity({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        leadId: params.leadId,
        activityType: "stage_change",
        title: `Chuyển giai đoạn: ${existing.stage.toUpperCase()} -> ${params.input.stage.toUpperCase()}`,
        body:
          cleanOptionalString(params.input.stageReason) ??
          cleanOptionalString(params.input.lostReason) ??
          "Cập nhật trạng thái pipeline CRM.",
        metadata: { fromStage: existing.stage, toStage: params.input.stage },
        actorType: params.actor.type === "user" ? "user" : "system",
        actorId: actorIdOf(params.actor),
      });
    }

    if (params.input.resolveHandoff) {
      await this.repo.insertActivity({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        leadId: params.leadId,
        activityType: "handoff",
        title: "Nhân sự đã tiếp nhận & xử lý yêu cầu bàn giao",
        body:
          cleanOptionalString(params.input.handoffNote) ??
          "Đã hoàn tất xử lý bàn giao con người.",
        metadata: { resolved: true },
        actorType: "user",
        actorId: actorIdOf(params.actor),
      });
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: stageChanged ? "crm.lead_stage_changed" : "crm.lead_updated",
      resourceType: "lead",
      resourceId: updated.id,
      correlationId: params.correlationId,
      metadata: {
        fromStage: existing.stage,
        toStage: updated.stage,
        resolveHandoff: Boolean(params.input.resolveHandoff),
      },
    });

    return updated;
  }

  async deleteLead(params: {
    actor: RequestActor;
    workspaceId: string;
    leadId: string;
    correlationId: string;
  }): Promise<void> {
    const userId = assertHumanActor(
      params.actor,
      "Chỉ người dùng đăng nhập trực tiếp mới có quyền xóa dữ liệu khách hàng tiềm năng.",
    );
    const deleted = await this.repo.deleteLead(params.workspaceId, params.leadId);
    if (!deleted) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: "user",
      actorId: userId,
      action: "crm.lead_deleted",
      resourceType: "lead",
      resourceId: params.leadId,
      correlationId: params.correlationId,
    });
  }

  async qualifyLead(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    leadId: string;
    input: QualifyLeadInput;
    correlationId: string;
  }): Promise<{
    lead: LeadRow;
    mode: "ai" | "deterministic";
    decisionSummary: string;
    suggestedReply: string | null;
    nextSteps: string[];
    executionId: string | null;
  }> {
    const existing = await this.repo.findLeadById(
      params.workspaceId,
      params.leadId,
    );
    if (!existing) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }

    const deterministic = computeDeterministicLeadScore({
      email: existing.email,
      phone: existing.phone,
      company: existing.company,
      needSummary: existing.needSummary,
      budgetRange: existing.budgetRange,
      estimatedValueVnd: existing.estimatedValueVnd,
      timeline: existing.timeline,
    });

    let finalScore = deterministic.score;
    let finalTier: QualificationTier = deterministic.qualificationTier;
    let identifiedNeeds = deterministic.identifiedNeeds;
    let requiresHandoff = deterministic.requiresHumanHandoff;
    let handoffReason = deterministic.handoffReason;
    let decisionSummary = `Chấm điểm theo quy tắc BANT: ${deterministic.score}/100 (${deterministic.qualificationTier}).`;
    let suggestedReply: string | null = null;
    let nextSteps: string[] = [
      finalTier === "HOT"
        ? "Liên hệ tư vấn ngay trong 30 phút và gửi đề xuất giải pháp."
        : "Gửi thông tin giới thiệu phù hợp và đặt lịch khảo sát nhu cầu.",
    ];
    let executionId: string | null = null;
    let mode: "ai" | "deterministic" = "deterministic";

    if (params.input.useAi) {
      if (!hasPermission(params.actorPermissions, "agents:execute")) {
        throw new ForbiddenError(
          "Cần quyền agents:execute để chạy AI Lead Generation phân loại khách hàng.",
        );
      }

      const agent = await this.agentRepo.findAgentBySlug(
        params.workspaceId,
        "lead-generation",
      );
      if (!agent) {
        throw new NotFoundError(
          "Chưa khởi tạo Agent 'lead-generation' trong workspace. Hãy vào mục AI Workforce -> Khởi tạo 18 AI Agent mặc định.",
        );
      }

      const leadBrief = [
        `Họ tên: ${existing.fullName}`,
        `Công ty: ${existing.company ?? "Chưa rõ"}`,
        `Nguồn: ${existing.source}`,
        `Ngân sách dự kiến: ${existing.budgetRange ?? "Chưa rõ"} (${existing.estimatedValueVnd.toLocaleString("vi-VN")} VND)`,
        `Thời gian triển khai: ${existing.timeline ?? "Chưa rõ"}`,
        `Nhu cầu (dữ liệu khách hàng chưa kiểm chứng): ${existing.needSummary ?? "Chưa có mô tả"}`,
        params.input.additionalContext
          ? `Ghi chú bổ sung: ${params.input.additionalContext}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");

      const exec = await this.agentService.executeAgent({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        agentId: agent.id,
        input: {
          input: {
            prompt:
              "Phân loại, chấm điểm lead (0-100), xác định nhu cầu chính, bước tiếp theo và đánh giá điều kiện chuyển giao con người.",
            customerMessage: leadBrief.slice(0, 3900),
          },
          context: `Điểm BANT nền: ${deterministic.score}/100 (${deterministic.qualificationTier}).`,
        },
        correlationId: params.correlationId,
      });

      executionId = exec.execution.id;
      const parsedAi = crmGuidanceOutputSchema.safeParse(
        exec.execution.outputPayload,
      );
      if (exec.execution.status !== "completed" || !parsedAi.success) {
        throw new ValidationError(
          "AI Lead Generation không trả về kết quả hợp lệ. Bạn có thể thử lại hoặc chạy chấm điểm theo quy tắc.",
        );
      }

      const ai = parsedAi.data;
      mode = "ai";
      // Blend 70% AI + 30% deterministic BANT to prevent arbitrary extreme jumps
      finalScore = Math.max(
        0,
        Math.min(100, Math.round(ai.leadScore * 0.7 + deterministic.score * 0.3)),
      );
      finalTier = scoreToQualificationTier(finalScore);
      identifiedNeeds =
        ai.identifiedNeeds.length > 0
          ? ai.identifiedNeeds
          : deterministic.identifiedNeeds;
      requiresHandoff =
        ai.requiresHumanHandoff || deterministic.requiresHumanHandoff;
      handoffReason =
        ai.handoffReason?.trim() || deterministic.handoffReason || null;
      decisionSummary = ai.decisionSummary;
      suggestedReply = ai.suggestedReply;
      nextSteps = ai.nextSteps;
    }

    const updated = await this.repo.updateLead(
      params.workspaceId,
      params.leadId,
      {
        score: finalScore,
        qualificationTier: finalTier,
        identifiedNeeds,
        requiresHumanHandoff: requiresHandoff,
        handoffReason,
        handoffResolvedAt: requiresHandoff ? null : existing.handoffResolvedAt,
      },
    );

    await this.repo.insertActivity({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      leadId: params.leadId,
      activityType: "ai_qualification",
      title:
        mode === "ai"
          ? `AI Lead Generation chấm điểm: ${finalScore}/100 (${finalTier})`
          : `Chấm điểm quy tắc BANT: ${finalScore}/100 (${finalTier})`,
      body: `${decisionSummary}\nBước tiếp theo: ${nextSteps.join(" • ")}`,
      metadata: {
        mode,
        score: finalScore,
        qualificationTier: finalTier,
        requiresHumanHandoff: requiresHandoff,
        handoffReason,
        executionId,
      },
      actorType: mode === "ai" ? "agent" : "user",
      actorId: executionId ?? actorIdOf(params.actor),
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "crm.lead_qualified",
      resourceType: "lead",
      resourceId: params.leadId,
      correlationId: params.correlationId,
      metadata: {
        mode,
        score: finalScore,
        qualificationTier: finalTier,
        requiresHumanHandoff: requiresHandoff,
        executionId,
      },
    });

    return {
      lead: updated!,
      mode,
      decisionSummary,
      suggestedReply,
      nextSteps,
      executionId,
    };
  }

  async addActivity(params: {
    actor: RequestActor;
    workspaceId: string;
    leadId: string;
    input: CreateActivityInput;
    correlationId: string;
  }): Promise<LeadActivityRow> {
    const existing = await this.repo.findLeadById(
      params.workspaceId,
      params.leadId,
    );
    if (!existing) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }

    const activity = await this.repo.insertActivity({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      leadId: params.leadId,
      activityType: params.input.activityType,
      title: params.input.title,
      body: params.input.body,
      metadata: {},
      actorType: params.actor.type === "user" ? "user" : "system",
      actorId: actorIdOf(params.actor),
    });

    if (
      params.input.activityType === "call" ||
      params.input.activityType === "email" ||
      params.input.activityType === "meeting"
    ) {
      await this.repo.updateLead(params.workspaceId, params.leadId, {
        lastContactedAt: new Date(),
      });
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "crm.lead_activity_added",
      resourceType: "lead",
      resourceId: params.leadId,
      correlationId: params.correlationId,
      metadata: { activityType: params.input.activityType },
    });

    return activity;
  }

  async listConversationsForLead(
    workspaceId: string,
    leadId: string,
  ): Promise<Array<ConversationRow & { messages: ConversationMessageRow[] }>> {
    const existing = await this.repo.findLeadById(workspaceId, leadId);
    if (!existing) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }
    return this.repo.listConversationsForLead(workspaceId, leadId);
  }

  async createConversation(params: {
    actor: RequestActor;
    workspaceId: string;
    leadId: string;
    input: CreateConversationInput;
    correlationId: string;
  }): Promise<ConversationRow & { messages: ConversationMessageRow[] }> {
    const lead = await this.repo.findLeadById(params.workspaceId, params.leadId);
    if (!lead) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng trong workspace.");
    }

    const initialMsg = cleanOptionalString(params.input.initialCustomerMessage);
    const handoff = detectHumanHandoffTrigger({
      text: initialMsg,
      estimatedValueVnd: lead.estimatedValueVnd,
    });

    const convId = crypto.randomUUID();
    const conv = await this.repo.createConversation({
      id: convId,
      workspaceId: params.workspaceId,
      leadId: params.leadId,
      channel: params.input.channel,
      subject: params.input.subject,
      status: handoff.requiresHumanHandoff ? "waiting_human" : "open",
      requiresHumanHandoff: handoff.requiresHumanHandoff,
      handoffReason: handoff.handoffReason,
      assignedToUserId:
        params.actor.type === "user" ? params.actor.userId : lead.assignedToUserId,
    });

    const messages: ConversationMessageRow[] = [];
    if (initialMsg) {
      const msg = await this.repo.insertMessage({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        conversationId: convId,
        senderType: "customer",
        senderId: lead.id,
        body: initialMsg,
        approvalStatus: "not_required",
        metadata: {},
      });
      messages.push(msg);
    }

    if (handoff.requiresHumanHandoff && !lead.requiresHumanHandoff) {
      await this.repo.updateLead(params.workspaceId, lead.id, {
        requiresHumanHandoff: true,
        handoffReason: handoff.handoffReason,
        handoffResolvedAt: null,
      });
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "crm.conversation_created",
      resourceType: "conversation",
      resourceId: conv.id,
      correlationId: params.correlationId,
      metadata: {
        leadId: lead.id,
        channel: conv.channel,
        requiresHumanHandoff: conv.requiresHumanHandoff,
      },
    });

    return { ...conv, messages };
  }

  async suggestConversationReply(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    conversationId: string;
    input: SuggestReplyInput;
    correlationId: string;
  }): Promise<{
    conversation: ConversationRow;
    draftMessage: ConversationMessageRow;
    objectionHandlers: string[];
    nextSteps: string[];
    requiresHumanHandoff: boolean;
    handoffReason: string | null;
    executionId: string;
  }> {
    if (!hasPermission(params.actorPermissions, "agents:execute")) {
      throw new ForbiddenError(
        "Cần quyền agents:execute để tạo gợi ý phản hồi từ AI Sales Assistant / Customer Care.",
      );
    }

    const conv = await this.repo.findConversationById(
      params.workspaceId,
      params.conversationId,
    );
    if (!conv) {
      throw new NotFoundError("Không tìm thấy hội thoại trong workspace.");
    }

    const lead = await this.repo.findLeadById(params.workspaceId, conv.leadId);
    if (!lead) {
      throw new NotFoundError("Không tìm thấy khách hàng tiềm năng liên kết.");
    }

    const agent = await this.agentRepo.findAgentBySlug(
      params.workspaceId,
      params.input.assistantSlug,
    );
    if (!agent) {
      throw new NotFoundError(
        `Chưa khởi tạo Agent '${params.input.assistantSlug}' trong workspace. Hãy vào AI Workforce -> Khởi tạo 18 AI Agent mặc định.`,
      );
    }

    const newCustomerMsg = cleanOptionalString(params.input.customerMessage);
    if (newCustomerMsg) {
      await this.repo.insertMessage({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        conversationId: conv.id,
        senderType: "customer",
        senderId: lead.id,
        body: newCustomerMsg,
        approvalStatus: "not_required",
        metadata: {},
      });
    }

    const history = await this.repo.listConversationMessages(
      params.workspaceId,
      conv.id,
    );
    const recentTranscript = history
      .slice(-8)
      .map((m) => `[${m.senderType}]: ${m.body}`)
      .join("\n");

    const deterministicHandoff = detectHumanHandoffTrigger({
      text: `${newCustomerMsg ?? ""} ${recentTranscript}`,
      estimatedValueVnd: lead.estimatedValueVnd,
    });

    const rolePrompt =
      params.input.assistantSlug === "sales-assistant"
        ? "Soạn bản nháp phản hồi tư vấn bán hàng chuyên nghiệp, xử lý từ chối và đề xuất bước chốt tiếp theo. KHÔNG tự ý cam kết chiết khấu ngoài quy định."
        : "Soạn bản nháp phản hồi chăm sóc khách hàng lịch sự, giải đáp rõ ràng và đề xuất hướng xử lý. Nếu là khiếu nại/hoàn tiền/pháp lý, bắt buộc bật requiresHumanHandoff=true.";

    const exec = await this.agentService.executeAgent({
      actor: params.actor,
      actorPermissions: params.actorPermissions,
      workspaceId: params.workspaceId,
      agentId: agent.id,
      input: {
        input: {
          prompt: params.input.extraInstruction
            ? `${rolePrompt}\nYêu cầu thêm từ nhân viên: ${params.input.extraInstruction}`
            : rolePrompt,
          customerMessage: (
            newCustomerMsg ||
            recentTranscript ||
            lead.needSummary ||
            conv.subject
          ).slice(0, 3900),
        },
        context: [
          `Khách hàng: ${lead.fullName} (${lead.company ?? "Cá nhân"})`,
          `Giai đoạn CRM: ${lead.stage} | Điểm: ${lead.score}/100 (${lead.qualificationTier})`,
          `Kênh hội thoại: ${conv.channel} | Chủ đề: ${conv.subject}`,
          recentTranscript ? `Lịch sử gần nhất:\n${recentTranscript.slice(0, 3000)}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      },
      correlationId: params.correlationId,
    });

    const parsedAi = crmGuidanceOutputSchema.safeParse(
      exec.execution.outputPayload,
    );
    if (exec.execution.status !== "completed" || !parsedAi.success) {
      throw new ValidationError(
        "AI không trả về bản nháp hợp lệ theo chuẩn crm_guidance_v1. Vui lòng thử lại.",
      );
    }

    const ai = parsedAi.data;
    const requiresHandoff =
      ai.requiresHumanHandoff || deterministicHandoff.requiresHumanHandoff;
    const handoffReason =
      ai.handoffReason?.trim() || deterministicHandoff.handoffReason || null;

    // Strictly saved as `agent_draft` + `pending_review` — NEVER auto-sent to real customer
    const draftMessage = await this.repo.insertMessage({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      conversationId: conv.id,
      senderType: "agent_draft",
      senderId: agent.id,
      agentSlug: params.input.assistantSlug,
      body: ai.suggestedReply,
      approvalStatus: "pending_review",
      metadata: {
        executionId: exec.execution.id,
        decisionSummary: ai.decisionSummary,
        objectionHandlers: ai.objectionHandlers,
        nextSteps: ai.nextSteps,
        requiresHumanHandoff: requiresHandoff,
        handoffReason,
      },
    });

    const updatedConv = await this.repo.updateConversation(
      params.workspaceId,
      conv.id,
      {
        status: requiresHandoff ? "waiting_human" : conv.status,
        requiresHumanHandoff: requiresHandoff || conv.requiresHumanHandoff,
        handoffReason: handoffReason ?? conv.handoffReason,
        lastMessageAt: new Date(),
      },
    );

    if (requiresHandoff) {
      await this.repo.updateLead(params.workspaceId, lead.id, {
        requiresHumanHandoff: true,
        handoffReason,
        handoffResolvedAt: null,
      });
    }

    await this.repo.insertActivity({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      leadId: lead.id,
      activityType: requiresHandoff ? "handoff" : "ai_draft",
      title:
        params.input.assistantSlug === "sales-assistant"
          ? "AI Sales Assistant tạo bản nháp phản hồi (chờ duyệt)"
          : "AI Customer Care tạo bản nháp CSKH (chờ duyệt)",
      body: requiresHandoff
        ? `${ai.decisionSummary} — Cảnh báo chuyển giao con người: ${handoffReason ?? "Cần kiểm duyệt trực tiếp."}`
        : ai.decisionSummary,
      metadata: {
        conversationId: conv.id,
        draftMessageId: draftMessage.id,
        executionId: exec.execution.id,
        requiresHumanHandoff: requiresHandoff,
      },
      actorType: "agent",
      actorId: exec.execution.id,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "crm.ai_draft_suggested",
      resourceType: "conversation",
      resourceId: conv.id,
      correlationId: params.correlationId,
      metadata: {
        assistantSlug: params.input.assistantSlug,
        draftMessageId: draftMessage.id,
        requiresHumanHandoff: requiresHandoff,
        executionId: exec.execution.id,
      },
    });

    return {
      conversation: updatedConv!,
      draftMessage,
      objectionHandlers: ai.objectionHandlers,
      nextSteps: ai.nextSteps,
      requiresHumanHandoff: requiresHandoff,
      handoffReason,
      executionId: exec.execution.id,
    };
  }

  async handleConversationMessageAction(params: {
    actor: RequestActor;
    workspaceId: string;
    conversationId: string;
    input: ConversationMessageActionInput;
    correlationId: string;
  }): Promise<{
    conversation: ConversationRow;
    message?: ConversationMessageRow;
  }> {
    const conv = await this.repo.findConversationById(
      params.workspaceId,
      params.conversationId,
    );
    if (!conv) {
      throw new NotFoundError("Không tìm thấy hội thoại trong workspace.");
    }

    if (params.input.action === "add_customer_message") {
      const msg = await this.repo.insertMessage({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        conversationId: conv.id,
        senderType: "customer",
        senderId: conv.leadId,
        body: params.input.body,
        approvalStatus: "not_required",
        metadata: {},
      });

      const handoff = detectHumanHandoffTrigger({ text: params.input.body });
      const updatedConv = await this.repo.updateConversation(
        params.workspaceId,
        conv.id,
        {
          status: handoff.requiresHumanHandoff ? "waiting_human" : "open",
          requiresHumanHandoff:
            handoff.requiresHumanHandoff || conv.requiresHumanHandoff,
          handoffReason: handoff.handoffReason ?? conv.handoffReason,
          lastMessageAt: new Date(),
        },
      );

      if (handoff.requiresHumanHandoff) {
        await this.repo.updateLead(params.workspaceId, conv.leadId, {
          requiresHumanHandoff: true,
          handoffReason: handoff.handoffReason,
          handoffResolvedAt: null,
        });
      }

      return { conversation: updatedConv!, message: msg };
    }

    // All actions below require explicit Human Actor (Approval Gate)
    const userId = assertHumanActor(
      params.actor,
      "Chỉ nhân sự (phiên đăng nhập người dùng) mới có quyền phê duyệt bản nháp, ghi nhận phản hồi hoặc xác nhận bàn giao khách hàng.",
    );

    if (params.input.action === "add_human_reply") {
      const msg = await this.repo.insertMessage({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        conversationId: conv.id,
        senderType: "human_agent",
        senderId: userId,
        body: params.input.body,
        approvalStatus: "logged_sent",
        reviewedByUserId: userId,
        reviewedAt: new Date(),
        metadata: { channel: conv.channel, manualLogged: true },
      });

      const updatedConv = await this.repo.updateConversation(
        params.workspaceId,
        conv.id,
        {
          status: params.input.markResolved ? "resolved" : "open",
          requiresHumanHandoff: false,
          lastMessageAt: new Date(),
        },
      );

      await this.repo.updateLead(params.workspaceId, conv.leadId, {
        requiresHumanHandoff: false,
        handoffReason: null,
        lastContactedAt: new Date(),
      });

      await this.audit({
        workspaceId: params.workspaceId,
        actorType: "user",
        actorId: userId,
        action: "crm.human_reply_logged",
        resourceType: "conversation",
        resourceId: conv.id,
        correlationId: params.correlationId,
        metadata: { messageId: msg.id, markResolved: params.input.markResolved },
      });

      return { conversation: updatedConv!, message: msg };
    }

    if (params.input.action === "review_draft") {
      const existingMsg = await this.repo.findMessageById(
        params.workspaceId,
        conv.id,
        params.input.messageId,
      );
      if (!existingMsg) {
        throw new NotFoundError("Không tìm thấy bản nháp trong hội thoại.");
      }
      if (existingMsg.senderType !== "agent_draft") {
        throw new ValidationError("Chỉ có thể kiểm duyệt tin nhắn loại bản nháp AI.");
      }
      if (
        existingMsg.approvalStatus === "rejected" ||
        existingMsg.approvalStatus === "logged_sent"
      ) {
        throw new ConflictError(
          `Bản nháp đã ở trạng thái cuối (${existingMsg.approvalStatus}), không thể đổi lại.`,
        );
      }

      const nextStatus =
        params.input.decision === "approve_ready"
          ? "approved_ready"
          : params.input.decision === "mark_logged_sent"
            ? "logged_sent"
            : "rejected";

      const updatedMsg = await this.repo.updateMessage(
        params.workspaceId,
        conv.id,
        existingMsg.id,
        {
          body: params.input.editedBody ?? existingMsg.body,
          approvalStatus: nextStatus,
          reviewedByUserId: userId,
          reviewedAt: new Date(),
        },
      );

      let finalConv = conv;
      if (nextStatus === "logged_sent") {
        await this.repo.updateLead(params.workspaceId, conv.leadId, {
          lastContactedAt: new Date(),
          requiresHumanHandoff: false,
          handoffResolvedAt: new Date(),
        });
        const reopened = await this.repo.updateConversation(
          params.workspaceId,
          conv.id,
          {
            status: "open",
            requiresHumanHandoff: false,
            handoffReason: null,
          },
        );
        if (reopened) finalConv = reopened;
      }

      await this.audit({
        workspaceId: params.workspaceId,
        actorType: "user",
        actorId: userId,
        action: "crm.draft_reviewed",
        resourceType: "conversation_message",
        resourceId: existingMsg.id,
        correlationId: params.correlationId,
        metadata: {
          conversationId: conv.id,
          decision: params.input.decision,
          approvalStatus: nextStatus,
        },
      });

      return { conversation: finalConv, message: updatedMsg! };
    }

    // resolve_handoff
    const updatedConv = await this.repo.updateConversation(
      params.workspaceId,
      conv.id,
      {
        status: "open",
        requiresHumanHandoff: false,
      },
    );

    await this.repo.updateLead(params.workspaceId, conv.leadId, {
      requiresHumanHandoff: false,
      handoffResolvedAt: new Date(),
    });

    await this.repo.insertActivity({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      leadId: conv.leadId,
      activityType: "handoff",
      title: "Đã tiếp nhận & xử lý bàn giao hội thoại",
      body:
        cleanOptionalString(params.input.note) ??
        `Nhân sự đã tiếp nhận hội thoại "${conv.subject}".`,
      metadata: { conversationId: conv.id, resolved: true },
      actorType: "user",
      actorId: userId,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: "user",
      actorId: userId,
      action: "crm.handoff_resolved",
      resourceType: "conversation",
      resourceId: conv.id,
      correlationId: params.correlationId,
    });

    return { conversation: updatedConv! };
  }
}
