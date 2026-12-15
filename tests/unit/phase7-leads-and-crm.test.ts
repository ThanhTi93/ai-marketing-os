import { describe, expect, it, vi } from "vitest";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/core/errors/app-error";
import {
  computeDeterministicLeadScore,
  detectHumanHandoffTrigger,
  normalizeEmail,
  normalizePhone,
} from "@/modules/crm/scoring";
import { CrmService } from "@/modules/crm/service";
import type { CrmRepository, LeadRow } from "@/modules/crm/repository";
import type { AgentRepository } from "@/modules/agents/repository";
import type { AgentService } from "@/modules/agents/service";
import type { RequestActor } from "@/types/auth";

const humanActor: RequestActor = {
  type: "user",
  userId: "user-1",
  email: "admin@aimarketingos.local",
  name: "Admin",
  ipAddress: "127.0.0.1",
};

const serviceActor: RequestActor = {
  type: "service",
  serviceAccountId: "sa-1",
  serviceAccountName: "n8n-bot",
  workspaceId: "ws-1",
  scopes: ["leads:read", "leads:manage", "agents:execute"],
  ipAddress: "127.0.0.1",
};

function makeLead(overrides: Partial<LeadRow> = {}): LeadRow {
  return {
    id: "lead-1",
    workspaceId: "ws-1",
    fullName: "Nguyễn Minh Anh",
    email: "minhanh@company.vn",
    emailNormalized: "minhanh@company.vn",
    phone: "0912345678",
    phoneNormalized: "0912345678",
    company: "Công ty ABC",
    source: "facebook",
    campaignId: null,
    stage: "new",
    score: 80,
    qualificationTier: "HOT",
    estimatedValueVnd: 50_000_000,
    budgetRange: "50 triệu",
    needSummary: "Cần báo giá gói triển khai marketing tự động trong tháng này",
    timeline: "Tháng này",
    identifiedNeeds: [],
    tags: [],
    requiresHumanHandoff: false,
    handoffReason: null,
    handoffResolvedAt: null,
    assignedToUserId: null,
    lostReason: null,
    lastContactedAt: null,
    createdByUserId: "user-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("Phase 7 — Lead Scoring & Normalization", () => {
  it("normalizes Vietnamese phone numbers and emails consistently", () => {
    expect(normalizePhone("+84 912-345-678")).toBe("0912345678");
    expect(normalizePhone("84912345678")).toBe("0912345678");
    expect(normalizePhone("0912 345 678")).toBe("0912345678");
    expect(normalizePhone("123")).toBeNull();
    expect(normalizeEmail("  Test@Example.VN ")).toBe("test@example.vn");
  });

  it("computes deterministic BANT scores and HOT/WARM/COLD/UNQUALIFIED tiers", () => {
    const hot = computeDeterministicLeadScore({
      email: "a@b.vn",
      phone: "0912345678",
      company: "ABC Corp",
      needSummary: "Cần báo giá và demo triển khai hệ thống cho đội sales 20 người",
      estimatedValueVnd: 60_000_000,
      timeline: "Triển khai trong tuần này",
    });
    expect(hot.score).toBeGreaterThanOrEqual(75);
    expect(hot.qualificationTier).toBe("HOT");

    const cold = computeDeterministicLeadScore({
      email: "x@y.vn",
      needSummary: "Hỏi chơi",
    });
    expect(cold.score).toBeLessThan(50);
    expect(["COLD", "UNQUALIFIED"]).toContain(cold.qualificationTier);
  });

  it("detects mandatory human handoff triggers for high-value deals and sensitive requests", () => {
    const highValue = detectHumanHandoffTrigger({
      estimatedValueVnd: 150_000_000,
    });
    expect(highValue.requiresHumanHandoff).toBe(true);

    const complaint = detectHumanHandoffTrigger({
      text: "Tôi muốn khiếu nại và yêu cầu hoàn tiền hợp đồng này",
    });
    expect(complaint.requiresHumanHandoff).toBe(true);

    const normal = detectHumanHandoffTrigger({
      text: "Cho mình xin bảng giá gói cơ bản nhé",
      estimatedValueVnd: 10_000_000,
    });
    expect(normal.requiresHumanHandoff).toBe(false);
  });
});

describe("Phase 7 — CRM Service Security, Deduplication & Human Gates", () => {
  it("blocks duplicate lead creation when normalized email or phone matches in workspace", async () => {
    const repo = {
      findDuplicateLead: vi.fn().mockResolvedValue(makeLead()),
    } as unknown as CrmRepository;

    const service = new CrmService(
      repo,
      {} as AgentRepository,
      {} as AgentService,
      vi.fn().mockResolvedValue(undefined),
    );

    await expect(
      service.createLead({
        actor: humanActor,
        workspaceId: "ws-1",
        input: {
          fullName: "Nguyễn Minh Anh",
          email: "MINHANH@company.vn",
          phone: "+84912345678",
          source: "facebook",
          estimatedValueVnd: 20_000_000,
          tags: [],
          allowDuplicate: false,
        },
        correlationId: "corr-1",
      }),
    ).rejects.toThrow(ConflictError);
  });

  it("rejects cross-workspace campaignId on lead creation", async () => {
    const repo = {
      campaignExistsInWorkspace: vi.fn().mockResolvedValue(false),
    } as unknown as CrmRepository;

    const service = new CrmService(
      repo,
      {} as AgentRepository,
      {} as AgentService,
      vi.fn().mockResolvedValue(undefined),
    );

    await expect(
      service.createLead({
        actor: humanActor,
        workspaceId: "ws-1",
        input: {
          fullName: "Trần Bảo",
          source: "website",
          campaignId: "camp-other-ws",
          estimatedValueVnd: 0,
          tags: [],
          allowDuplicate: false,
        },
        correlationId: "corr-2",
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it("enforces agents:execute permission for AI qualification and preserves deterministic handoff safety net", async () => {
    const lead = makeLead({
      estimatedValueVnd: 200_000_000,
      needSummary: "Cần báo giá gói Enterprise cho 50 nhân sự",
    });
    const repo = {
      findLeadById: vi.fn().mockResolvedValue(lead),
      updateLead: vi.fn().mockImplementation(async (_ws, _id, patch) => ({
        ...lead,
        ...patch,
      })),
      insertActivity: vi.fn().mockResolvedValue({ id: "act-1" }),
    } as unknown as CrmRepository;

    const agentRepo = {
      findAgentBySlug: vi.fn().mockResolvedValue({ id: "agent-lead-gen" }),
    } as unknown as AgentRepository;

    const agentService = {
      executeAgent: vi.fn().mockResolvedValue({
        execution: {
          id: "exec-1",
          status: "completed",
          outputPayload: {
            decisionSummary: "Lead tiềm năng cao.",
            leadScore: 90,
            qualificationTier: "HOT",
            identifiedNeeds: ["Tự động hóa marketing cho 50 nhân sự"],
            suggestedReply: "Chào anh/chị, chúng tôi sẽ gửi đề xuất gói Enterprise.",
            objectionHandlers: [],
            nextSteps: ["Đặt lịch demo"],
            requiresHumanHandoff: false, // Even if AI says false, deterministic 200M VND must force true!
          },
        },
        steps: [],
      }),
    } as unknown as AgentService;

    const service = new CrmService(
      repo,
      agentRepo,
      agentService,
      vi.fn().mockResolvedValue(undefined),
    );

    await expect(
      service.qualifyLead({
        actor: humanActor,
        actorPermissions: ["leads:manage"], // missing agents:execute
        workspaceId: "ws-1",
        leadId: "lead-1",
        input: { useAi: true },
        correlationId: "corr-3",
      }),
    ).rejects.toThrow(ForbiddenError);

    const res = await service.qualifyLead({
      actor: humanActor,
      actorPermissions: ["leads:manage", "agents:execute"],
      workspaceId: "ws-1",
      leadId: "lead-1",
      input: { useAi: true },
      correlationId: "corr-4",
    });

    expect(res.mode).toBe("ai");
    expect(res.lead.requiresHumanHandoff).toBe(true);
    expect(res.lead.qualificationTier).toBe("HOT");
  });

  it("strictly requires human actor for deleting leads and approving AI drafts", async () => {
    const repo = {
      findConversationById: vi.fn().mockResolvedValue({
        id: "conv-1",
        workspaceId: "ws-1",
        leadId: "lead-1",
        channel: "zalo",
        subject: "Tư vấn",
        status: "open",
        requiresHumanHandoff: false,
      }),
    } as unknown as CrmRepository;

    const service = new CrmService(
      repo,
      {} as AgentRepository,
      {} as AgentService,
      vi.fn().mockResolvedValue(undefined),
    );

    await expect(
      service.deleteLead({
        actor: serviceActor,
        workspaceId: "ws-1",
        leadId: "lead-1",
        correlationId: "corr-5",
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      service.handleConversationMessageAction({
        actor: serviceActor,
        workspaceId: "ws-1",
        conversationId: "conv-1",
        input: {
          action: "review_draft",
          messageId: "msg-1",
          decision: "mark_logged_sent",
        },
        correlationId: "corr-6",
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("saves AI Sales Assistant suggestions strictly as pending_review drafts and blocks re-reviewing terminal drafts", async () => {
    const lead = makeLead();
    const conv = {
      id: "conv-1",
      workspaceId: "ws-1",
      leadId: "lead-1",
      channel: "facebook_messenger",
      subject: "Hỏi báo giá",
      status: "open",
      requiresHumanHandoff: false,
      handoffReason: null,
      assignedToUserId: "user-1",
      lastMessageAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const insertMessage = vi.fn().mockImplementation(async (val) => ({
      ...val,
      createdAt: new Date(),
    }));

    const repo = {
      findConversationById: vi.fn().mockResolvedValue(conv),
      findLeadById: vi.fn().mockResolvedValue(lead),
      listConversationMessages: vi.fn().mockResolvedValue([]),
      insertMessage,
      updateConversation: vi.fn().mockResolvedValue(conv),
      updateLead: vi.fn().mockResolvedValue(lead),
      insertActivity: vi.fn().mockResolvedValue({ id: "act-2" }),
      findMessageById: vi.fn().mockResolvedValue({
        id: "msg-draft-1",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        senderType: "agent_draft",
        approvalStatus: "logged_sent",
        body: "Đã gửi",
      }),
    } as unknown as CrmRepository;

    const agentRepo = {
      findAgentBySlug: vi.fn().mockResolvedValue({ id: "agent-sales" }),
    } as unknown as AgentRepository;

    const agentService = {
      executeAgent: vi.fn().mockResolvedValue({
        execution: {
          id: "exec-sales-1",
          status: "completed",
          outputPayload: {
            decisionSummary: "Gợi ý tư vấn gói phù hợp.",
            leadScore: 82,
            qualificationTier: "HOT",
            identifiedNeeds: ["Tăng lead Facebook"],
            suggestedReply: "Chào anh/chị, cảm ơn đã quan tâm...",
            objectionHandlers: ["Cam kết minh bạch KPI"],
            nextSteps: ["Gửi brochure"],
            requiresHumanHandoff: false,
          },
        },
        steps: [],
      }),
    } as unknown as AgentService;

    const service = new CrmService(
      repo,
      agentRepo,
      agentService,
      vi.fn().mockResolvedValue(undefined),
    );

    const draftRes = await service.suggestConversationReply({
      actor: humanActor,
      actorPermissions: ["leads:manage", "agents:execute"],
      workspaceId: "ws-1",
      conversationId: "conv-1",
      input: {
        assistantSlug: "sales-assistant",
        customerMessage: "Bên bạn có gói dùng thử không?",
      },
      correlationId: "corr-7",
    });

    expect(draftRes.draftMessage.senderType).toBe("agent_draft");
    expect(draftRes.draftMessage.approvalStatus).toBe("pending_review");

    await expect(
      service.handleConversationMessageAction({
        actor: humanActor,
        workspaceId: "ws-1",
        conversationId: "conv-1",
        input: {
          action: "review_draft",
          messageId: "msg-draft-1",
          decision: "reject",
        },
        correlationId: "corr-8",
      }),
    ).rejects.toThrow(ConflictError);
  });
});
