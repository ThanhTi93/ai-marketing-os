import crypto from "crypto";
import { describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  createGoogleServiceAccountJwt,
  parseServiceAccountJson,
} from "@/modules/integrations/google-oauth";
import type { AgentRepository } from "@/modules/agents/repository";
import type { AgentService } from "@/modules/agents/service";
import type {
  AnalyticsOverviewSnapshot,
  AnalyticsRepository,
} from "@/modules/analytics/repository";
import {
  generateReportSchema,
  runDailyCycleSchema,
  upsertDailyMetricSchema,
} from "@/modules/analytics/schemas";
import { AnalyticsService } from "@/modules/analytics/service";
import { runAutoPilotDailyCycle } from "@/modules/automation/daily-cycle";
import type { RequestActor } from "@/types/auth";

const humanActor: RequestActor = {
  type: "user",
  userId: "user-1",
  email: "admin@aimarketingos.local",
  name: "Admin",
  ipAddress: "127.0.0.1",
};

const sampleSnapshot: AnalyticsOverviewSnapshot = {
  periodDays: 7,
  content: {
    totalIdeas: 12,
    totalContents: 5,
    approvedOrPublished: 4,
    publishedJobs: 3,
    failedJobs: 0,
  },
  crm: {
    totalLeads: 10,
    hotLeads: 4,
    wonLeads: 2,
    conversionRatePct: 20,
    pipelineValueVnd: 120_000_000,
    wonValueVnd: 40_000_000,
  },
  aiCost: {
    totalRuns: 18,
    completedRuns: 17,
    failedRuns: 1,
    totalTokens: 24500,
    totalCostUsd: 0.045,
  },
  channelTotals: {
    impressions: 10000,
    clicks: 450,
    engagements: 620,
    ctrPct: 4.5,
    reportedLeads: 10,
    reportedConversions: 2,
    revenueVnd: 40_000_000,
    adSpendVnd: 8_000_000,
    roas: 5,
  },
  byChannel: [],
  experiments: { total: 2, running: 1, won: 1 },
};

describe("Phase 8 — Analytics Validation, AI Reports & Auto-Pilot Security", () => {
  it("validates daily metrics, report generation, and Auto-Pilot schemas", () => {
    const metric = upsertDailyMetricSchema.parse({
      metricDate: "2026-11-26",
      channel: "facebook",
      impressions: 2000,
      clicks: 90,
      revenueVnd: 15_000_000,
    });
    expect(metric.channel).toBe("facebook");
    expect(metric.impressions).toBe(2000);

    expect(() =>
      upsertDailyMetricSchema.parse({
        metricDate: "26-11-2026",
        channel: "facebook",
      }),
    ).toThrow();

    const rep = generateReportSchema.parse({});
    expect(rep.period).toBe("daily");
    expect(rep.agentSlug).toBe("growth-optimizer");

    const cycle = runDailyCycleSchema.parse({});
    expect(cycle.channel).toBe("facebook");
    expect(cycle.refreshWebsiteUrl).toBe(true);
  });

  it("enforces agents:execute for AI report generation and auto-creates proposed growth experiments", async () => {
    const insertReport = vi.fn().mockImplementation(async (val) => val);
    const insertExperiment = vi.fn().mockImplementation(async (val) => val);
    const repo = {
      getOverviewSnapshot: vi.fn().mockResolvedValue(sampleSnapshot),
      insertReport,
      insertExperiment,
    } as unknown as AnalyticsRepository;

    const agentRepo = {
      findAgentBySlug: vi.fn().mockResolvedValue({ id: "agent-growth" }),
    } as unknown as AgentRepository;

    const agentService = {
      executeAgent: vi.fn().mockResolvedValue({
        execution: {
          id: "exec-growth-1",
          status: "completed",
          outputPayload: {
            decisionSummary: "ROAS đạt 5x, cần mở rộng nội dung Facebook & SEO.",
            period: "weekly",
            keyFindings: ["CTR Facebook đạt 4.5%", "Tỷ lệ chốt CRM đạt 20%"],
            rootCauses: ["Thiếu bài viết so sánh lộ trình học"],
            growthExperiments: [
              {
                hypothesis: "Thêm case study học viên đầu bài tăng CTR thêm 25%",
                metricToTrack: "CTR Facebook",
                nextAction: "A/B test 2 mẫu mở bài tuần này",
              },
            ],
            nextCyclePriorities: ["Đẩy mạnh 5 bài SEO khóa học IT"],
          },
        },
        steps: [],
      }),
    } as unknown as AgentService;

    const service = new AnalyticsService(
      repo,
      agentRepo,
      agentService,
      vi.fn().mockResolvedValue(undefined),
    );

    await expect(
      service.generateReport({
        actor: humanActor,
        actorPermissions: ["analytics:read"], // missing agents:execute
        workspaceId: "ws-1",
        input: {
          period: "weekly",
          agentSlug: "growth-optimizer",
          useAi: true,
          autoCreateExperiments: true,
        },
        correlationId: "corr-p8-1",
      }),
    ).rejects.toThrow(ForbiddenError);

    const res = await service.generateReport({
      actor: humanActor,
      actorPermissions: ["analytics:read", "agents:execute"],
      workspaceId: "ws-1",
      input: {
        period: "weekly",
        agentSlug: "growth-optimizer",
        useAi: true,
        autoCreateExperiments: true,
      },
      correlationId: "corr-p8-2",
    });

    expect(res.report.agentSlug).toBe("growth-optimizer");
    expect(res.createdExperiments).toHaveLength(1);
    expect(res.createdExperiments[0]?.status).toBe("proposed");
  });

  it("blocks Auto-Pilot Daily Cycle if actor lacks agents:execute or content:write", async () => {
    await expect(
      runAutoPilotDailyCycle({
        actor: humanActor,
        actorPermissions: ["agents:execute"], // missing content:write
        workspaceId: "ws-1",
        input: {
          channel: "facebook",
          desiredIdeasCount: 5,
          refreshWebsiteUrl: false,
          generateGrowthReport: false,
        },
        correlationId: "corr-p8-3",
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("parses Google Service Account JSON and signs RS256 JWT assertion for permanent GSC auth", () => {
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });

    const rawJson = JSON.stringify({
      type: "service_account",
      client_email: "gsc-bot@my-project.iam.gserviceaccount.com",
      private_key: privateKey,
    });

    const parsed = parseServiceAccountJson(rawJson);
    expect(parsed?.clientEmail).toBe("gsc-bot@my-project.iam.gserviceaccount.com");
    expect(parseServiceAccountJson("ya29.short-lived-token")).toBeNull();

    const jwt = createGoogleServiceAccountJwt({
      clientEmail: parsed!.clientEmail,
      privateKey: parsed!.privateKey,
      scope: "https://www.googleapis.com/auth/webmasters.readonly",
      nowSeconds: 1_700_000_000,
    });
    expect(jwt.split(".")).toHaveLength(3);
  });
});
