import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  AGENT_SCHEMA_REGISTRY,
  analyticsReportOutputSchema,
  contentCritiqueOutputSchema,
  contentDraftOutputSchema,
  crmGuidanceOutputSchema,
  generalMarketingOutputSchema,
  seoBriefOutputSchema,
  videoScriptOutputSchema,
} from "@/config/agent-schemas";
import { DEFAULT_18_MARKETING_AGENTS } from "@/config/default-agents";
import { extractJsonFromModelText } from "@/core/agent-engine/executor";
import { ForbiddenError } from "@/core/errors/app-error";
import { createDefaultToolRegistry } from "@/core/tools/registry";
import { resolveDirectorDelegatedPlan } from "@/modules/agents/command-runner";
import {
  cmsMutationSchema,
  isAllowedCmsCollection,
  mutateWebsiteCmsCollection,
} from "@/modules/integrations/website-cms-write";
import type { ServiceActor } from "@/types/auth";

describe("QA Full-System Scenario Suite — 21 AI Agents, Security, Orchestration & Schemas", () => {
  describe("Scenario 1 — All 21 AI Agents Integrity, Tool-Permission Parity & Multi-Industry Cleanliness", () => {
    const registry = createDefaultToolRegistry();
    const registeredTools = new Map(
      registry.listAvailable().map((t) => [t.name, t]),
    );

    it("has 21 unique agents with valid schemas, existing tools, and matching required permissions (zero silently-stripped tools)", () => {
      expect(DEFAULT_18_MARKETING_AGENTS.length).toBeGreaterThanOrEqual(21);
      const slugs = new Set<string>();

      for (const agent of DEFAULT_18_MARKETING_AGENTS) {
        expect(slugs.has(agent.slug), `Duplicate slug: ${agent.slug}`).toBe(
          false,
        );
        slugs.add(agent.slug);

        expect(
          AGENT_SCHEMA_REGISTRY[agent.inputSchemaKey],
          `Invalid inputSchemaKey on ${agent.slug}`,
        ).toBeDefined();
        expect(
          AGENT_SCHEMA_REGISTRY[agent.outputSchemaKey],
          `Invalid outputSchemaKey on ${agent.slug}`,
        ).toBeDefined();

        for (const toolName of agent.allowedTools) {
          const toolSpec = registeredTools.get(toolName);
          expect(
            toolSpec,
            `Tool '${toolName}' on agent '${agent.slug}' does not exist in ToolRegistry`,
          ).toBeDefined();

          const hasRequiredPerm =
            agent.permissions.includes("*") ||
            agent.permissions.includes(toolSpec!.requiredPermission);
          expect(
            hasRequiredPerm,
            `Agent '${agent.slug}' has allowedTool '${toolName}' but lacks requiredPermission '${toolSpec!.requiredPermission}'`,
          ).toBe(true);
        }
      }
    });

    it("contains zero hardcoded single-industry niche strings across all 21 agent configs", () => {
      const forbiddenNicheRegex =
        /daykemit|học viên|đào tạo lập trình|giải cứu đồ án|gia sư/i;
      for (const agent of DEFAULT_18_MARKETING_AGENTS) {
        const blob = [
          agent.name,
          agent.role,
          agent.description,
          agent.objective,
          agent.systemPrompt,
          ...agent.responsibilities,
        ].join("\n");
        expect(
          forbiddenNicheRegex.test(blob),
          `Agent '${agent.slug}' still contains hardcoded single-niche wording`,
        ).toBe(false);
      }
    });
  });

  describe("Scenario 2 — New Tools (webpage_content_reader & channel_analytics_reader) & JSON Extractor", () => {
    const registry = createDefaultToolRegistry();

    it("enforces RBAC permissions on webpage_content_reader and channel_analytics_reader", async () => {
      await expect(
        registry.executeWithGuard({
          toolName: "webpage_content_reader",
          rawInput: { url: "https://example.com" },
          allowedTools: ["webpage_content_reader"],
          agentPermissions: ["agents:execute", "workspace:read"], // missing knowledge:read
          ctx: {
            workspaceId: "ws-1",
            agentId: "agent-1",
            actorPermissions: ["agents:execute", "knowledge:read"],
            readWebpageContent: async () => ({
              url: "https://example.com",
              ok: true,
              title: "Example",
              metaDescription: "Desc",
              headings: ["H1: Example"],
              excerpt: "Body",
              note: "ok",
            }),
          },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      const analyticsAllowed = await registry.executeWithGuard({
        toolName: "channel_analytics_reader",
        rawInput: { days: 30 },
        allowedTools: ["channel_analytics_reader"],
        agentPermissions: ["agents:execute", "analytics:read"],
        ctx: {
          workspaceId: "ws-1",
          agentId: "agent-1",
          actorPermissions: ["agents:execute", "analytics:read"],
          readChannelAnalytics: async (days = 30) => ({
            periodDays: days,
            contentByChannel: { website: { total: 5, published: 3 } },
            leads: { total: 12, hot: 4, warm: 5, pendingHandoffs: 1 },
            aiUsage: { executions: 40, estimatedCostUsd: 0.12 },
          }),
        },
      });
      expect(analyticsAllowed).toMatchObject({
        periodDays: 30,
        leads: { total: 12, hot: 4 },
      });
    });

    it("extractJsonFromModelText recovers JSON even when preceded by a non-JSON markdown code block", () => {
      const messyModelOutput = [
        "Here is a quick bash snippet:",
        "```bash",
        "echo 'not json'",
        "```",
        'Now the real output: {"decisionSummary":"OK","summary":"Done","keyPoints":["a"],"recommendedActions":[{"priority":"high","action":"x","expectedOutcome":"y"}],"confidence":0.9}',
      ].join("\n");

      const parsed = extractJsonFromModelText(messyModelOutput) as Record<
        string,
        unknown
      >;
      expect(parsed.decisionSummary).toBe("OK");
      expect(parsed.confidence).toBe(0.9);
      expect(() => extractJsonFromModelText("   ")).toThrow();
    });
  });

  describe("Scenario 3 — Multi-Industry Website CMS Security & Human Approval Gate", () => {
    it("allows arbitrary clean public table names across industries and blocks sensitive/malicious names", () => {
      for (const okTable of [
        "blog_posts",
        "products",
        "services",
        "categories",
        "real_estate_listings",
        "courses",
        "banners",
        "testimonials",
      ]) {
        expect(isAllowedCmsCollection(okTable), okTable).toBe(true);
        expect(
          cmsMutationSchema.safeParse({
            action: "create",
            collection: okTable,
            data: { title: "Test item" },
          }).success,
        ).toBe(true);
      }

      for (const badTable of [
        "accounts",
        "users",
        "sessions",
        "payments",
        "leads",
        "orders",
        "customers",
        "tokens",
        "audit_logs",
        "admins",
        "blog_posts; DROP TABLE users",
        "../accounts",
        "",
      ]) {
        expect(isAllowedCmsCollection(badTable), badTable).toBe(false);
        expect(
          cmsMutationSchema.safeParse({
            action: "update",
            collection: badTable,
            id: 1,
            data: { title: "Hack" },
          }).success,
        ).toBe(false);
      }
    });

    it("blocks ServiceActor (automated/bot) from directly mutating Website CMS database (Approval Gate)", async () => {
      const serviceActor: ServiceActor = {
        type: "service",
        serviceAccountId: "sa-1",
        serviceAccountName: "n8n-bot",
        workspaceId: "ws-1",
        scopes: ["*"],
        ipAddress: "127.0.0.1",
      };

      await expect(
        mutateWebsiteCmsCollection({
          workspaceId: "ws-1",
          integrationId: "int-1",
          actor: serviceActor,
          input: {
            action: "create",
            collection: "products",
            data: { title: "Unauthorized Bot Product" },
          },
          correlationId: "corr-qa-1",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe("Scenario 4 — AI Marketing Director Orchestration Edge Cases", () => {
    const availableAgents = new Map(
      DEFAULT_18_MARKETING_AGENTS.map((a) => [
        a.slug,
        { name: a.name, role: a.role },
      ]),
    );

    it("blocks text-only writers on TikTok channel and guarantees video-creator in auto_draft", () => {
      const plan = resolveDirectorDelegatedPlan({
        directorOutput: {
          delegatedSpecialists: [
            {
              slug: "content-writer",
              taskPrompt: "Viết bài chữ dài",
              reason: "Sai kênh TikTok",
            },
            {
              slug: "trend-hunter",
              taskPrompt: "Săn trend 9:16 mới nhất",
              reason: "Bắt trend nhanh",
            },
          ],
        },
        command: "Làm video TikTok bán sản phẩm mới",
        directorText: "",
        availableAgents,
        maxSpecialists: 3,
        targetChannel: "tiktok",
        executionMode: "auto_draft",
      });

      expect(plan.map((p) => p.slug)).not.toContain("content-writer");
      expect(plan.map((p) => p.slug)).toEqual(["trend-hunter", "video-creator"]);
    });

    it("strips production writers in ideas_only mode and guarantees idea-generator runs last", () => {
      const plan = resolveDirectorDelegatedPlan({
        directorOutput: {
          delegatedSpecialists: [
            {
              slug: "website-manager",
              taskPrompt: "Viết thẳng bài",
              reason: "Không hợp lệ ở ideas_only",
            },
            {
              slug: "seo-specialist",
              taskPrompt: "Soi GSC & Sitemap",
              reason: "Kiểm tra từ khóa Quick-Win",
            },
            {
              slug: "market-researcher",
              taskPrompt: "Phân tích đối thủ",
              reason: "Tìm điểm khác biệt",
            },
          ],
        },
        command: "Lên ý tưởng SEO cho sản phẩm thương mại điện tử",
        directorText: "",
        availableAgents,
        maxSpecialists: 3,
        targetChannel: "website",
        executionMode: "ideas_only",
      });

      expect(plan.map((p) => p.slug)).not.toContain("website-manager");
      expect(plan.map((p) => p.slug)).toEqual([
        "seo-specialist",
        "market-researcher",
        "idea-generator",
      ]);
    });

    it("falls back cleanly when Director omits delegatedSpecialists", () => {
      const plan = resolveDirectorDelegatedPlan({
        directorOutput: { delegatedSpecialists: null },
        command: "Viết bài Facebook thu hút khách hàng mua hàng",
        directorText: "",
        availableAgents,
        maxSpecialists: 2,
        targetChannel: "facebook",
        executionMode: "auto_draft",
      });
      expect(plan.map((p) => p.slug)).toEqual([
        "idea-generator",
        "facebook-manager",
      ]);
    });
  });

  describe("Scenario 5 — 2026 Upgraded Schemas (.nullish() Safety & QA Hard-Block)", () => {
    it("accepts nullish optional fields across all upgraded schemas without false Zod rejections", () => {
      expect(
        generalMarketingOutputSchema.safeParse({
          decisionSummary: "OK",
          summary: "Summary",
          keyPoints: ["Point 1"],
          recommendedActions: [
            { priority: "high", action: "Act", expectedOutcome: "Out" },
          ],
          delegatedSpecialists: null,
          visualSpec: null,
          confidence: 0.85,
        }).success,
      ).toBe(true);

      expect(
        contentDraftOutputSchema.safeParse({
          decisionSummary: "OK",
          title: "Tiêu đề bài đăng Facebook",
          channel: "facebook",
          hook: "Hook thu hút",
          body: "Nội dung bài viết đủ dài hơn hai mươi ký tự để hợp lệ.",
          cta: "Inbox ngay!",
          metaTitle: null,
          metaDescription: null,
          focusKeyword: null,
          slug: null,
          firstCommentCta: null,
          abVariants: null,
        }).success,
      ).toBe(true);

      expect(
        crmGuidanceOutputSchema.safeParse({
          decisionSummary: "OK",
          leadScore: 75,
          qualificationTier: "HOT",
          identifiedNeeds: ["Báo giá"],
          suggestedReply: "Chào bạn, mình gửi thông tin chi tiết nhé.",
          nextSteps: ["Chốt lịch tư vấn"],
          requiresHumanHandoff: false,
          handoffReason: null,
          sentiment: "positive",
          ticketPriority: null,
        }).success,
      ).toBe(true);

      expect(
        seoBriefOutputSchema.safeParse({
          decisionSummary: "OK",
          primaryKeyword: "ghế công thái học",
          searchIntent: "commercial",
          secondaryKeywords: ["ghế văn phòng chống đau lưng"],
          topicCluster: "Nội thất văn phòng",
          metaTitle: "Top 5 Ghế Công Thái Học Chống Đau Lưng Đáng Mua Nhất",
          metaDescription:
            "So sánh chi tiết 5 mẫu ghế công thái học bảo vệ cột sống, bảng giá minh bạch và kinh nghiệm chọn mua chuẩn cho dân văn phòng.",
          slug: "top-5-ghe-cong-thai-hoc-chong-dau-lung",
          headingStructure: ["H1: Top 5 Ghế Công Thái Học", "H2: Tiêu chí chọn mua"],
          schemaMarkupType: "Article",
          eeatRequirements: null,
          faqQuestions: ["Ghế công thái học có thực sự đỡ đau lưng không?"],
        }).success,
      ).toBe(true);

      expect(
        videoScriptOutputSchema.safeParse({
          decisionSummary: "OK",
          assetStatus: "SCRIPT_ONLY",
          title: "Video 9:16 test",
          hookFirst3Seconds: "Đừng mua sản phẩm này trước khi xem hết 30 giây!",
          storyboard: [
            {
              sceneNumber: 1,
              durationSec: 5,
              visualShot: "Cận cảnh sản phẩm",
              dialogue: "Lời thoại mở đầu",
              onScreenText: "Đừng mua vội!",
            },
          ],
          caption: "Caption test",
          hashtags: ["#review"],
          cta: "Bấm giỏ hàng",
          audioDirection: null,
          retentionHooks: null,
          pinnedCommentCta: "Link ưu đãi ở đây",
        }).success,
      ).toBe(true);

      expect(
        analyticsReportOutputSchema.safeParse({
          decisionSummary: "OK",
          period: "weekly",
          keyFindings: ["Organic clicks tăng 18%"],
          growthExperiments: [
            {
              hypothesis: "Đổi hook câu hỏi tăng CTR",
              metricToTrack: "CTR",
              nextAction: "Test 3 biến thể tiêu đề",
              iceScore: 24,
              ownerAgentSlug: "website-manager",
            },
          ],
          dataGaps: null,
          nextCyclePriorities: ["Đẩy 5 từ khóa Quick-Win"],
        }).success,
      ).toBe(true);
    });

    it("hard-blocks QA verdict=PASS when totalScore < 85 or critical issue exists", () => {
      const lowScorePass = contentCritiqueOutputSchema.safeParse({
        decisionSummary: "Test",
        totalScore: 78,
        verdict: "PASS",
        hasCriticalViolation: false,
        strengths: ["Good"],
        issues: [],
        revisionInstructions: [],
      });
      expect(lowScorePass.success).toBe(false);

      const criticalPass = contentCritiqueOutputSchema.safeParse({
        decisionSummary: "Test",
        totalScore: 92,
        verdict: "PASS",
        hasCriticalViolation: true,
        strengths: ["Good"],
        issues: [
          {
            severity: "critical",
            category: "policy",
            description: "Cam kết phóng đại 100%",
            suggestion: "Bỏ cam kết tuyệt đối",
          },
        ],
        revisionInstructions: ["Sửa lại câu cam kết"],
      });
      expect(criticalPass.success).toBe(false);
    });
  });
});
