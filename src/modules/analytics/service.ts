import "server-only";
import crypto from "crypto";
import { analyticsReportOutputSchema } from "@/config/agent-schemas";
import { hasPermission } from "@/config/permissions";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { AgentRepository } from "@/modules/agents/repository";
import { AgentService } from "@/modules/agents/service";
import type { RequestActor } from "@/types/auth";
import {
  AnalyticsRepository,
  type AnalyticsOverviewSnapshot,
  type DailyMetricRow,
  type GrowthExperimentRow,
  type MarketingReportRow,
} from "./repository";
import type {
  CreateExperimentInput,
  GenerateReportInput,
  UpdateExperimentInput,
  UpsertDailyMetricInput,
} from "./schemas";

function actorIdOf(actor: RequestActor): string {
  return actor.type === "user" ? actor.userId : actor.serviceAccountId;
}

export class AnalyticsService {
  constructor(
    private readonly repo: AnalyticsRepository = new AnalyticsRepository(),
    private readonly agentRepo: AgentRepository = new AgentRepository(),
    private readonly agentService: AgentService = new AgentService(),
    private readonly audit: typeof recordAuditLog = recordAuditLog,
  ) {}

  async getOverview(
    workspaceId: string,
    periodDays = 30,
  ): Promise<AnalyticsOverviewSnapshot> {
    return this.repo.getOverviewSnapshot(workspaceId, periodDays);
  }

  async getDashboardBundle(workspaceId: string, periodDays = 30) {
    const [overview, dailyMetrics, reports, experiments] = await Promise.all([
      this.repo.getOverviewSnapshot(workspaceId, periodDays),
      this.repo.listDailyMetrics(workspaceId),
      this.repo.listReports(workspaceId),
      this.repo.listExperiments(workspaceId),
    ]);
    return { overview, dailyMetrics, reports, experiments };
  }

  async upsertDailyMetric(params: {
    actor: RequestActor;
    workspaceId: string;
    input: UpsertDailyMetricInput;
    correlationId: string;
  }): Promise<DailyMetricRow> {
    const row = await this.repo.upsertDailyMetric({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      metricDate: params.input.metricDate,
      channel: params.input.channel,
      impressions: params.input.impressions,
      clicks: params.input.clicks,
      engagements: params.input.engagements,
      leadsCount: params.input.leadsCount,
      conversionsCount: params.input.conversionsCount,
      revenueVnd: params.input.revenueVnd,
      adSpendVnd: params.input.adSpendVnd,
      source: params.input.source,
      notes: params.input.notes ?? null,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "analytics.daily_metric_upserted",
      resourceType: "daily_metric",
      resourceId: row.id,
      correlationId: params.correlationId,
      metadata: {
        metricDate: row.metricDate,
        channel: row.channel,
        source: row.source,
      },
    });

    return row;
  }

  async generateReport(params: {
    actor: RequestActor;
    actorPermissions: readonly string[];
    workspaceId: string;
    input: GenerateReportInput;
    correlationId: string;
  }): Promise<{
    report: MarketingReportRow;
    createdExperiments: GrowthExperimentRow[];
  }> {
    const periodDays =
      params.input.period === "daily"
        ? 1
        : params.input.period === "weekly"
          ? 7
          : 30;
    const snapshot = await this.repo.getOverviewSnapshot(
      params.workspaceId,
      periodDays,
    );

    let decisionSummary = `Báo cáo ${params.input.period}: ${snapshot.content.totalContents} bài viết, ${snapshot.crm.totalLeads} lead (${snapshot.crm.wonLeads} chốt), chi phí AI $${snapshot.aiCost.totalCostUsd}.`;
    let keyFindings: string[] = [
      `Nội dung: ${snapshot.content.totalIdeas} ý tưởng -> ${snapshot.content.totalContents} bài viết (${snapshot.content.publishedJobs} đã xuất bản).`,
      `CRM & Chuyển đổi: ${snapshot.crm.totalLeads} leads (${snapshot.crm.hotLeads} HOT), tỷ lệ chốt ${snapshot.crm.conversionRatePct}%, doanh thu chốt ${snapshot.crm.wonValueVnd.toLocaleString("vi-VN")} VND.`,
      `Chi phí AI: ${snapshot.aiCost.totalRuns} lượt chạy, ${snapshot.aiCost.totalTokens.toLocaleString("vi-VN")} tokens ($${snapshot.aiCost.totalCostUsd}).`,
    ];
    let rootCauses: string[] = [];
    let nextCyclePriorities: string[] = [
      snapshot.content.totalContents === 0
        ? "Chạy chu kỳ sản xuất nội dung đầu tiên để phủ đều Facebook, Website SEO và TikTok."
        : "Tối ưu các bài viết đạt tỷ lệ chuyển đổi cao và nhân bản định dạng hiệu quả.",
      "Theo dõi sát các Lead HOT và phản hồi nhanh qua Sales Assistant.",
    ];
    let growthExperimentsToCreate: Array<{
      hypothesis: string;
      metricToTrack: string;
      nextAction: string;
    }> = [];
    let executionId: string | null = null;
    let usedAgentSlug = "deterministic";

    if (params.input.useAi) {
      if (!hasPermission(params.actorPermissions, "agents:execute")) {
        throw new ForbiddenError(
          "Cần quyền agents:execute để chạy AI Data Analyst / Growth Optimizer.",
        );
      }

      const agent = await this.agentRepo.findAgentBySlug(
        params.workspaceId,
        params.input.agentSlug,
      );
      if (!agent) {
        throw new NotFoundError(
          `Chưa khởi tạo Agent '${params.input.agentSlug}' trong workspace. Hãy vào AI Workforce -> Khởi tạo 18 AI Agent mặc định.`,
        );
      }

      const exec = await this.agentService.executeAgent({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        agentId: agent.id,
        input: {
          input: {
            prompt:
              params.input.focusArea?.trim() ||
              `Phân tích dữ liệu marketing chu kỳ ${params.input.period}, chỉ ra nguyên nhân gốc, đề xuất thử nghiệm tăng trưởng cụ thể và ưu tiên chu kỳ tới.`,
            period: params.input.period,
          },
          context: `Số liệu thực tế từ PostgreSQL (${periodDays} ngày gần nhất):\n${JSON.stringify(snapshot, null, 2).slice(0, 6000)}`,
        },
        correlationId: params.correlationId,
      });

      executionId = exec.execution.id;
      const parsedAi = analyticsReportOutputSchema.safeParse(
        exec.execution.outputPayload,
      );
      if (exec.execution.status !== "completed" || !parsedAi.success) {
        throw new ValidationError(
          "AI Analytics không trả về báo cáo hợp lệ theo chuẩn analytics_report_v1.",
        );
      }

      usedAgentSlug = params.input.agentSlug;
      decisionSummary = parsedAi.data.decisionSummary;
      keyFindings = parsedAi.data.keyFindings;
      rootCauses = parsedAi.data.rootCauses;
      nextCyclePriorities = parsedAi.data.nextCyclePriorities;
      growthExperimentsToCreate = parsedAi.data.growthExperiments;
    }

    const periodLabel =
      params.input.period === "daily"
        ? "Hàng ngày"
        : params.input.period === "weekly"
          ? "Hàng tuần"
          : "Hàng tháng";
    const todayStr = new Date().toISOString().slice(0, 10);

    const report = await this.repo.insertReport({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      period: params.input.period,
      title: `Báo cáo Tăng trưởng ${periodLabel} (${todayStr})`,
      agentSlug: usedAgentSlug,
      executionId,
      decisionSummary,
      keyFindings,
      rootCauses,
      nextCyclePriorities,
      metricsSnapshot: snapshot as unknown as Record<string, unknown>,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
    });

    const createdExperiments: GrowthExperimentRow[] = [];
    if (
      params.input.autoCreateExperiments &&
      growthExperimentsToCreate.length > 0
    ) {
      for (const exp of growthExperimentsToCreate.slice(0, 3)) {
        const created = await this.repo.insertExperiment({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          title: exp.hypothesis.slice(0, 120),
          channel: "multi_channel",
          hypothesis: exp.hypothesis,
          metricToTrack: exp.metricToTrack,
          nextAction: exp.nextAction,
          status: "proposed",
          reportId: report.id,
          createdByUserId:
            params.actor.type === "user" ? params.actor.userId : null,
        });
        createdExperiments.push(created);
      }
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "analytics.report_generated",
      resourceType: "marketing_report",
      resourceId: report.id,
      correlationId: params.correlationId,
      metadata: {
        period: report.period,
        agentSlug: usedAgentSlug,
        experimentsCreated: createdExperiments.length,
      },
    });

    return { report, createdExperiments };
  }

  async createExperiment(params: {
    actor: RequestActor;
    workspaceId: string;
    input: CreateExperimentInput;
    correlationId: string;
  }): Promise<GrowthExperimentRow> {
    const created = await this.repo.insertExperiment({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      title: params.input.title,
      channel: params.input.channel,
      hypothesis: params.input.hypothesis,
      metricToTrack: params.input.metricToTrack,
      nextAction: params.input.nextAction,
      status: "proposed",
      baselineValue: params.input.baselineValue ?? null,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
    });

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "analytics.experiment_created",
      resourceType: "growth_experiment",
      resourceId: created.id,
      correlationId: params.correlationId,
    });

    return created;
  }

  async updateExperiment(params: {
    actor: RequestActor;
    workspaceId: string;
    experimentId: string;
    input: UpdateExperimentInput;
    correlationId: string;
  }): Promise<GrowthExperimentRow> {
    const updated = await this.repo.updateExperiment(
      params.workspaceId,
      params.experimentId,
      {
        ...(params.input.status !== undefined
          ? { status: params.input.status }
          : {}),
        ...(params.input.baselineValue !== undefined
          ? { baselineValue: params.input.baselineValue }
          : {}),
        ...(params.input.resultValue !== undefined
          ? { resultValue: params.input.resultValue }
          : {}),
        ...(params.input.outcomeSummary !== undefined
          ? { outcomeSummary: params.input.outcomeSummary }
          : {}),
        ...(params.input.nextAction !== undefined
          ? { nextAction: params.input.nextAction }
          : {}),
      },
    );
    if (!updated) {
      throw new NotFoundError("Không tìm thấy thử nghiệm tăng trưởng.");
    }

    await this.audit({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "analytics.experiment_updated",
      resourceType: "growth_experiment",
      resourceId: updated.id,
      correlationId: params.correlationId,
      metadata: { status: updated.status },
    });

    return updated;
  }
}
