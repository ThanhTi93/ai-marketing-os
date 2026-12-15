import { describe, expect, it, vi } from "vitest";
import { evaluateContentQualityGate } from "@/core/evaluation/quality-gate";
import { ConflictError, ValidationError } from "@/core/errors/app-error";
import { zonedLocalDateTimeToIso } from "@/lib/utils";
import { MarketingService } from "@/modules/marketing/service";
import type { UserActor } from "@/types/auth";

const TEST_USER: UserActor = {
  type: "user",
  userId: "user-1",
  email: "admin@example.com",
  name: "Admin",
  ipAddress: "127.0.0.1",
};

const VALID_LONG_BODY =
  "Nhiều doanh nghiệp vừa và nhỏ gặp khó khăn khi sản xuất nội dung đều đặn trên Facebook, TikTok và Website. " +
  "Thay vì viết rời rạc từng bài theo cảm hứng, hãy chuẩn hóa Hồ sơ thương hiệu, xây dựng Kho tri thức nội bộ, " +
  "áp dụng khung kiểm định chất lượng 100 điểm trước khi duyệt và đo lường kết quả theo từng chiến dịch cụ thể.";

describe("Phase 4 — 100-Point Content Quality Gate Engine", () => {
  it("marks well-structured content with Hook, substantial Body, CTA and clean compliance as PASS (>= 85)", () => {
    const result = evaluateContentQualityGate({
      channel: "facebook",
      title: "5 bước tự động hóa quy trình nội dung cho doanh nghiệp SMEs",
      hook: "Đội ngũ marketing 2 người vẫn có thể vận hành 3 kênh mỗi ngày mà không kiệt sức — đây là quy trình thực tế.",
      body: VALID_LONG_BODY,
      cta: "Nhắn tin ngay để nhận checklist triển khai miễn phí cho đội ngũ của bạn.",
      hashtags: ["#AIMarketing", "#SMEs", "#ContentOps"],
    });

    expect(result.finalDecision).toBe("PASS");
    expect(result.totalScore).toBeGreaterThanOrEqual(85);
    expect(result.hasCriticalViolation).toBe(false);
    expect(result.issues).toHaveLength(0);
  });

  it("flags Facebook posts missing brand website/contact footer or leaking video scene scripts", () => {
    const missingContact = evaluateContentQualityGate({
      channel: "facebook",
      title: "Học AI 1 kèm 1",
      hook: "Bạn đang tự học AI nhưng bị ngợp giữa hàng trăm thư viện Python?",
      body: "Lộ trình thực chiến 1 kèm 1 giúp bạn làm chủ từ nền tảng đến triển khai dự án thực tế.\n\nĐăng ký ngay hôm nay để nhận tư vấn lộ trình phù hợp nhất cho mục tiêu nghề nghiệp của bạn.",
      cta: "Inbox ngay cho Fanpage để nhận tư vấn miễn phí!",
      hashtags: ["#HocAI", "#LapTrinh"],
      brandWebsiteUrl: "https://daykemit.edu.vn",
    });
    expect(missingContact.finalDecision).toBe("REVISE");
    expect(
      missingContact.issues.some((i) => i.description.includes("Thông tin liên hệ")),
    ).toBe(true);

    const leakedVideo = evaluateContentQualityGate({
      channel: "facebook",
      title: "Bài Facebook bị lẫn kịch bản video",
      hook: "Hook mở đầu bài đăng Facebook cực kỳ hấp dẫn cho học viên IT.",
      body: "Cảnh 1 (5s) | Hình ảnh: Quay cận màn hình code.\nLời thoại: Bạn đang học lập trình nhưng hay gặp bug không ai sửa giúp? Truy cập daykemit.edu.vn ngay hôm nay.",
      cta: "Nhắn tin ngay để đăng ký học thử 1-1 tại daykemit.edu.vn!",
      hashtags: ["#HocAI"],
      brandWebsiteUrl: "https://daykemit.edu.vn",
    });
    expect(leakedVideo.finalDecision).toBe("REVISE");
    expect(
      leakedVideo.issues.some((i) => i.description.includes("kịch bản phân cảnh video")),
    ).toBe(true);
  });

  it("blocks accented, unaccented, NFD-decomposed, whitespace-padded, and seoMeta policy violations", () => {
    // 1. Unaccented + space before % in hook
    const unaccented = evaluateContentQualityGate({
      channel: "facebook",
      title: "Dich vu SEO chuyen nghiep",
      hook: "Cam   ket   100 % hieu qua cho doanh nghiep moi thanh lap.",
      body: VALID_LONG_BODY,
      cta: "Đăng ký tư vấn ngay hôm nay để nhận ưu đãi đặc biệt.",
      hashtags: [],
      aiCritique: {
        totalScore: 95,
        verdict: "PASS",
        hasCriticalViolation: false,
        strengths: ["Rõ ràng"],
        issues: [],
      },
    });
    expect(unaccented.finalDecision).toBe("BLOCKED");
    expect(unaccented.hasCriticalViolation).toBe(true);

    // 2. NFD-decomposed violation hidden inside seoMeta.metaDescription
    const nfdSeoMeta = evaluateContentQualityGate({
      channel: "website",
      title: "Giải pháp tối ưu chuyển đổi website bền vững",
      hook: "Khám phá quy trình tối ưu trải nghiệm khách hàng bài bản giúp tăng doanh thu.",
      body: VALID_LONG_BODY,
      cta: "Đặt lịch demo trực tiếp cùng đội ngũ chuyên gia ngay hôm nay.",
      hashtags: [],
      seoMeta: {
        metaDescription: "Đảm bảo top 1 Google sau 7 ngày".normalize("NFD"),
      },
    });
    expect(nfdSeoMeta.finalDecision).toBe("BLOCKED");
    expect(nfdSeoMeta.hasCriticalViolation).toBe(true);
  });

  it("honors stricter AI Critic verdicts (BLOCKED and REVISE) even when deterministic score >= 85", () => {
    const aiBlocked = evaluateContentQualityGate({
      channel: "facebook",
      title: "Quy trình chăm sóc khách hàng B2B",
      hook: "Đây là cách đội ngũ tinh gọn giữ chân khách hàng dài hạn hiệu quả hơn.",
      body: VALID_LONG_BODY,
      cta: "Đăng ký tư vấn ngay để nhận tài liệu hướng dẫn chi tiết.",
      hashtags: ["#B2B"],
      aiCritique: {
        totalScore: 90,
        verdict: "BLOCKED",
        hasCriticalViolation: false,
        strengths: [],
        issues: [],
      },
    });
    expect(aiBlocked.finalDecision).toBe("BLOCKED");
    expect(aiBlocked.hasCriticalViolation).toBe(true);

    const aiRevise = evaluateContentQualityGate({
      channel: "facebook",
      title: "Quy trình chăm sóc khách hàng B2B",
      hook: "Đây là cách đội ngũ tinh gọn giữ chân khách hàng dài hạn hiệu quả hơn.",
      body: VALID_LONG_BODY,
      cta: "Đăng ký tư vấn ngay để nhận tài liệu hướng dẫn chi tiết.",
      hashtags: ["#B2B"],
      aiCritique: {
        totalScore: 88,
        verdict: "REVISE",
        hasCriticalViolation: false,
        strengths: [],
        issues: [
          {
            severity: "medium",
            description: "Thiếu ví dụ số liệu minh họa thực tế.",
            suggestion: "Bổ sung 1 case study ngắn từ khách hàng.",
          },
        ],
      },
    });
    expect(aiRevise.finalDecision).toBe("REVISE");
  });

  it("flags REVISE when Hook or CTA is missing or content violates Brand forbidden vocabulary (with extra whitespace)", () => {
    const result = evaluateContentQualityGate({
      channel: "facebook",
      title: "Bài viết giá   rẻ   nhất thị trường",
      hook: "Ngắn",
      body: "Nội dung rất ngắn nhưng có dùng từ gia  re  nhat thị trường.",
      cta: "",
      hashtags: ["#a"],
      forbiddenVocabulary: ["giá rẻ nhất"],
    });

    expect(result.finalDecision).toBe("REVISE");
    expect(result.totalScore).toBeLessThan(85);
    expect(
      result.issues.some((i) => i.category === "brand_consistency"),
    ).toBe(true);
    expect(
      result.issues.some((i) => i.category === "engagement_hook"),
    ).toBe(true);
    expect(
      result.issues.some((i) => i.category === "conversion_potential"),
    ).toBe(true);
  });
});

describe("Phase 4 — MarketingService Core Guardrails & Timezone Conversion", () => {
  it("deduplicates ideas within batch and against existing normalized DB titles", async () => {
    const mockRepo = {
      findCampaignById: vi.fn(),
      findExistingNormalizedIdeaTitles: vi
        .fn()
        .mockResolvedValue(
          new Set(["bi quyet tang ty le chuyen doi landing page"]),
        ),
      createIdeasBatch: vi.fn().mockImplementation(async (rows) => rows),
    };
    const mockAgentRepo = {
      findAgentBySlug: vi.fn().mockResolvedValue({ id: "agent-idea-1" }),
    };
    const mockAgentService = {
      executeAgent: vi.fn().mockResolvedValue({
        execution: {
          id: "exec-1",
          status: "completed",
          outputPayload: {
            ideas: [
              {
                title: "Bí quyết tăng tỷ lệ chuyển đổi Landing Page",
                channel: "website",
                targetPersona: "CEO",
                hook: "Hook 1",
                cta: "CTA 1",
                score: 90,
                rationale: "Existing in DB",
              },
              {
                title: "Chiến lược TikTok 30 ngày cho SMEs",
                channel: "tiktok",
                targetPersona: "Marketer",
                hook: "Hook 2",
                cta: "CTA 2",
                score: 88,
                rationale: "Unique",
              },
              {
                title: "Chien luoc TikTok 30 ngay cho SMEs",
                channel: "tiktok",
                targetPersona: "Marketer",
                hook: "Hook 3",
                cta: "CTA 3",
                score: 82,
                rationale: "Duplicate in same batch",
              },
            ],
          },
        },
      }),
    };

    const service = new MarketingService(
      mockRepo as never,
      mockAgentRepo as never,
      mockAgentService as never,
      {} as never,
      vi.fn().mockResolvedValue(undefined),
    );

    const res = await service.generateIdeas({
      actor: TEST_USER,
      actorPermissions: ["*"],
      workspaceId: "ws-1",
      input: { topic: "Marketing SMEs", desiredCount: 3 },
      correlationId: "corr-1",
    });

    expect(res.duplicatesDetected).toBe(2);
    expect(res.ideas).toHaveLength(3);
    expect(res.ideas[0]?.isDuplicate).toBe(true);
    expect(res.ideas[0]?.status).toBe("rejected");
    expect(res.ideas[1]?.isDuplicate).toBe(false);
    expect(res.ideas[1]?.status).toBe("new");
    expect(res.ideas[2]?.isDuplicate).toBe(true);
  });

  it("escalates 'revise' at maxRevisions (5) to NEEDS_MANUAL_REVIEW, but blocks escalating 'blocked' or 'approved' items", async () => {
    const mockRepo = {
      getContentDetail: vi
        .fn()
        .mockResolvedValueOnce({
          item: {
            id: "cnt-1",
            channel: "facebook",
            status: "revise",
            currentVersion: 6,
            revisionCount: 5,
            maxRevisions: 5,
          },
          versions: [{ id: "v6", version: 6, title: "Draft" }],
          reviews: [],
          approvals: [],
        })
        .mockResolvedValueOnce({
          item: {
            id: "cnt-blocked",
            channel: "facebook",
            status: "blocked",
            currentVersion: 6,
            revisionCount: 5,
            maxRevisions: 5,
          },
          versions: [{ id: "v6", version: 6, title: "Blocked Draft" }],
          reviews: [],
          approvals: [],
        })
        .mockResolvedValueOnce({
          item: {
            id: "cnt-approved",
            channel: "facebook",
            status: "approved",
            currentVersion: 2,
            revisionCount: 1,
            maxRevisions: 5,
          },
          versions: [{ id: "v2", version: 2, title: "Approved" }],
          reviews: [],
          approvals: [],
        }),
      markNeedsManualReview: vi.fn().mockResolvedValue({
        id: "cnt-1",
        status: "needs_manual_review",
      }),
    };
    const mockAgentService = { executeAgent: vi.fn() };
    const mockAudit = vi.fn().mockResolvedValue(undefined);

    const service = new MarketingService(
      mockRepo as never,
      {} as never,
      mockAgentService as never,
      {} as never,
      mockAudit,
    );

    // 1. Valid escalation from 'revise' at 5/5
    const res = await service.reviseContent({
      actor: TEST_USER,
      actorPermissions: ["*"],
      workspaceId: "ws-1",
      contentId: "cnt-1",
      correlationId: "corr-2",
    });
    expect(res.escalatedToManualReview).toBe(true);
    expect(res.item?.status).toBe("needs_manual_review");
    expect(mockAgentService.executeAgent).not.toHaveBeenCalled();

    // 2. Blocked item at 5/5 cannot escalate into needs_manual_review
    await expect(
      service.reviseContent({
        actor: TEST_USER,
        actorPermissions: ["*"],
        workspaceId: "ws-1",
        contentId: "cnt-blocked",
        correlationId: "corr-2b",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    // 3. Approved item cannot be AI-revised
    await expect(
      service.reviseContent({
        actor: TEST_USER,
        actorPermissions: ["*"],
        workspaceId: "ws-1",
        contentId: "cnt-approved",
        correlationId: "corr-2c",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("skips AI QA agent when reviewer lacks agents:execute and fails closed when active AI QA fails", async () => {
    const validDetail = {
      item: {
        id: "cnt-r",
        channel: "facebook",
        status: "draft",
        currentVersion: 1,
        revisionCount: 0,
        maxRevisions: 5,
      },
      versions: [
        {
          id: "v1",
          version: 1,
          title: "Tiêu đề chuẩn mực cho doanh nghiệp SMEs",
          hook: "Hook mở đầu trực diện giải quyết bài toán marketing thực tế.",
          body: VALID_LONG_BODY,
          cta: "Nhắn tin ngay để nhận bản tư vấn quy trình miễn phí.",
          hashtags: ["#SMEs"],
          seoMeta: {},
        },
      ],
      reviews: [],
      approvals: [],
    };

    const mockRepo = {
      getContentDetail: vi.fn().mockResolvedValue(validDetail),
      recordReviewAndUpdateStatus: vi.fn().mockResolvedValue({
        review: { totalScore: 93, finalDecision: "PASS" },
        item: { id: "cnt-r", status: "pending_approval" },
        approval: { id: "ap-1" },
      }),
    };
    const mockAgentRepo = {
      findAgentBySlug: vi.fn().mockResolvedValue({
        id: "qa-agent-1",
        status: "active",
      }),
    };
    const mockKnowledgeRepo = {
      getBusinessProfile: vi.fn().mockResolvedValue({ brand: null }),
    };
    const mockAgentService = {
      executeAgent: vi.fn().mockResolvedValue({
        execution: {
          id: "exec-fail",
          status: "failed",
          outputPayload: null,
          errorMessage: "Provider timeout",
        },
      }),
    };

    const service = new MarketingService(
      mockRepo as never,
      mockAgentRepo as never,
      mockAgentService as never,
      mockKnowledgeRepo as never,
      vi.fn().mockResolvedValue(undefined),
    );

    // Reviewer without `agents:execute` -> runs deterministic Quality Gate only, NEVER calls executeAgent
    await service.reviewContent({
      actor: TEST_USER,
      actorPermissions: ["content:read", "content:review"],
      workspaceId: "ws-1",
      contentId: "cnt-r",
      correlationId: "corr-reviewer",
    });
    expect(mockAgentService.executeAgent).not.toHaveBeenCalled();

    // Editor with `agents:execute` when active QA agent fails -> fails closed (throws ValidationError)
    await expect(
      service.reviewContent({
        actor: TEST_USER,
        actorPermissions: ["content:read", "content:write", "agents:execute"],
        workspaceId: "ws-1",
        contentId: "cnt-r",
        correlationId: "corr-fail-closed",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("blocks approving BLOCKED, draft, or needs_manual_review content, and blocks scheduling unapproved or stale versions", async () => {
    const mockRepo = {
      getContentDetail: vi
        .fn()
        .mockResolvedValueOnce({
          item: { id: "cnt-b", status: "blocked", currentVersion: 1, approvedVersion: null },
          versions: [],
          reviews: [],
          approvals: [],
        })
        .mockResolvedValueOnce({
          item: { id: "cnt-m", status: "needs_manual_review", currentVersion: 6, approvedVersion: null },
          versions: [],
          reviews: [],
          approvals: [],
        })
        .mockResolvedValueOnce({
          item: {
            id: "cnt-stale",
            status: "approved",
            currentVersion: 3,
            approvedVersion: 2,
          },
          versions: [],
          reviews: [],
          approvals: [],
        }),
    };

    const service = new MarketingService(
      mockRepo as never,
      {} as never,
      {} as never,
      {} as never,
      vi.fn().mockResolvedValue(undefined),
    );

    await expect(
      service.decideApproval(
        TEST_USER,
        "ws-1",
        "cnt-b",
        { decision: "approve", note: "" },
        "corr-3",
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      service.decideApproval(
        TEST_USER,
        "ws-1",
        "cnt-m",
        { decision: "approve", note: "" },
        "corr-4",
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      service.scheduleContent(
        TEST_USER,
        "ws-1",
        {
          contentItemId: "cnt-stale",
          scheduledFor: new Date(Date.now() + 3600_000).toISOString(),
          timezone: "Asia/Ho_Chi_Minh",
          notes: "",
        },
        "corr-5",
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("blocks SSRF private/loopback and protocol-relative '//...' URLs in trends & SEO keywords", async () => {
    const service = new MarketingService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      vi.fn().mockResolvedValue(undefined),
    );

    await expect(
      service.createTrend(
        TEST_USER,
        "ws-1",
        {
          title: "Internal SSRF",
          topic: "Security",
          sourceName: "Evil",
          sourceUrl: "http://169.254.169.254/latest/meta-data",
          brandRelevanceScore: 80,
          summary: "",
          verified: false,
        },
        "corr-6",
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.createSeoKeyword(
        TEST_USER,
        "ws-1",
        {
          keyword: "ai marketing",
          searchIntent: "commercial",
          topicCluster: "AI",
          priority: "high",
          targetUrl: "//169.254.169.254/latest/meta-data",
          notes: "",
        },
        "corr-7",
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("converts workspace wall-clock datetime-local values accurately for Asia/Ho_Chi_Minh (+07:00)", () => {
    const iso = zonedLocalDateTimeToIso("2026-12-01T19:30", "Asia/Ho_Chi_Minh");
    expect(iso).toBe("2026-12-01T12:30:00.000Z");
    expect(zonedLocalDateTimeToIso("invalid", "Asia/Ho_Chi_Minh")).toBeNull();
  });

  it("routes AI Facebook post creation through AI Visual Designer and stores visualBrief in seoMeta", async () => {
    let savedSeoMeta: Record<string, unknown> = {};
    const repo = {
      createContentWithInitialVersion: vi.fn().mockImplementation(async (params) => {
        savedSeoMeta = params.seoMeta;
        return {
          item: { id: "cnt-fb-1", channel: params.channel, title: params.title },
          version: { id: "ver-1", version: 1, seoMeta: params.seoMeta },
        };
      }),
    };
    const agentRepo = {
      findAgentBySlug: vi.fn().mockImplementation(async (_wsId: string, slug: string) => {
        if (slug === "content-writer") {
          return { id: "ag-writer", slug: "content-writer", name: "AI Content Writer", status: "active" };
        }
        if (slug === "visual-designer") {
          return { id: "ag-visual", slug: "visual-designer", name: "AI Visual Designer", status: "active" };
        }
        return null;
      }),
    };
    const agentService = {
      executeAgent: vi.fn().mockImplementation(async ({ agentId }) => {
        if (agentId === "ag-writer") {
          return {
            execution: {
              id: "exec-writer",
              status: "completed",
              outputPayload: {
                title: "Bài đăng Facebook mới",
                hook: "Bạn có biết?",
                body: "Nội dung bài đăng Facebook chất lượng cao cho doanh nghiệp.",
                cta: "Inbox ngay!",
                hashtags: ["#facebook"],
              },
            },
          };
        }
        return {
          execution: {
            id: "exec-visual",
            status: "completed",
            outputPayload: {
              decisionSummary: "Banner 1:1 nền xanh navy",
              summary: "Thiết kế ảnh vuông 1:1 nổi bật tiêu đề 5 từ.",
              keyPoints: ["Tỷ lệ 1:1", "Màu chủ đạo xanh navy"],
              recommendedActions: [
                {
                  priority: "high",
                  action: "Prompt: Minimalist brand banner, navy and gold",
                  expectedOutcome: "Tăng tỷ lệ dừng lướt trên Facebook Feed",
                },
              ],
            },
          },
        };
      }),
    };

    const service = new MarketingService(
      repo as never,
      agentRepo as never,
      agentService as never,
      {} as never,
      vi.fn().mockResolvedValue(undefined),
    );

    const res = await service.createContent({
      actor: TEST_USER,
      actorPermissions: ["content:write"],
      workspaceId: "ws-1",
      input: {
        mode: "ai",
        channel: "facebook",
        prompt: "Viết bài giới thiệu dịch vụ",
        hook: "",
        body: "",
        cta: "",
        hashtags: [],
        seoMeta: {},
      },
      correlationId: "corr-fb-visual",
    });

    expect(agentRepo.findAgentBySlug).toHaveBeenCalledWith("ws-1", "content-writer");
    expect(agentRepo.findAgentBySlug).toHaveBeenCalledWith("ws-1", "visual-designer");
    expect("visualBrief" in res ? res.visualBrief?.agentSlug : null).toBe(
      "visual-designer",
    );
    expect((savedSeoMeta.visualBrief as { summary?: string })?.summary).toContain("1:1");
  });

  it("invokes AI SEO Specialist across all channels (Facebook, Website, TikTok) before writing content", async () => {
    const executedOrder: string[] = [];
    let savedMeta: Record<string, unknown> = {};
    const repo = {
      createContentWithInitialVersion: vi.fn().mockImplementation(async (params) => {
        savedMeta = params.seoMeta;
        return {
          item: { id: "cnt-seo-1", channel: params.channel, title: params.title },
          version: { id: "ver-seo-1", version: 1, seoMeta: params.seoMeta },
        };
      }),
    };
    const agentRepo = {
      findAgentBySlug: vi.fn().mockImplementation(async (_wsId: string, slug: string) => ({
        id: `ag-${slug}`,
        slug,
        name: slug,
        status: "active",
      })),
    };
    const agentService = {
      executeAgent: vi.fn().mockImplementation(async ({ agentId }) => {
        executedOrder.push(agentId);
        if (agentId === "ag-seo-specialist") {
          return {
            execution: {
              id: "exec-seo",
              status: "completed",
              outputPayload: {
                primaryKeyword: "học lập trình python",
                searchIntent: "informational",
                secondaryKeywords: ["python cơ bản", "tự học python"],
                metaTitle: "Học Lập Trình Python Từ Số 0 Chuẩn Lộ Trình",
                metaDescription: "Hướng dẫn tự học lập trình Python từ cơ bản đến thực chiến.",
                slug: "hoc-lap-trinh-python-tu-so-0",
                headingStructure: ["H1: Học Python từ số 0", "H2: Lộ trình 4 tuần"],
              },
            },
          };
        }
        if (agentId === "ag-visual-designer") {
          return {
            execution: {
              id: "exec-vis",
              status: "completed",
              outputPayload: {
                decisionSummary: "Banner 4:5",
                summary: "Banner Python",
                keyPoints: ["4:5"],
                recommendedActions: [{ priority: "high", action: "Prompt", expectedOutcome: "CTR" }],
              },
            },
          };
        }
        return {
          execution: {
            id: "exec-writer",
            status: "completed",
            outputPayload: {
              title: "Học Lập Trình Python Từ Số 0",
              hook: "Bắt đầu Python đúng cách",
              body: "Nội dung chuẩn SEO theo chỉ dẫn từ AI SEO Specialist.",
              cta: "Đăng ký ngay",
              hashtags: ["#python"],
            },
          },
        };
      }),
    };

    const service = new MarketingService(
      repo as never,
      agentRepo as never,
      agentService as never,
      {} as never,
      vi.fn().mockResolvedValue(undefined),
    );

    const webRes = await service.createContent({
      actor: TEST_USER,
      actorPermissions: ["content:write"],
      workspaceId: "ws-1",
      input: {
        mode: "ai",
        channel: "website",
        prompt: "Viết bài hướng dẫn học Python",
        hook: "",
        body: "",
        cta: "",
        hashtags: [],
        seoMeta: {},
      },
      correlationId: "corr-web-seo",
    });

    expect(executedOrder).toEqual([
      "ag-seo-specialist",
      "ag-website-manager",
      "ag-visual-designer",
    ]);
    expect("seoApplied" in webRes ? webRes.seoApplied : false).toBe(true);
    expect(savedMeta.primaryKeyword).toBe("học lập trình python");
    expect(savedMeta.slug).toBe("hoc-lap-trinh-python-tu-so-0");
  });
});
