import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/database";
import {
  agentExecutions,
  contentIdeas,
  contentItems,
  conversionEvents,
  dailyMetrics,
  growthExperiments,
  leads,
  marketingReports,
  publishingJobs,
} from "@/database/schema";

export type DailyMetricRow = typeof dailyMetrics.$inferSelect;
export type MarketingReportRow = typeof marketingReports.$inferSelect;
export type GrowthExperimentRow = typeof growthExperiments.$inferSelect;

export interface AnalyticsOverviewSnapshot {
  periodDays: number;
  content: {
    totalIdeas: number;
    totalContents: number;
    approvedOrPublished: number;
    publishedJobs: number;
    failedJobs: number;
  };
  crm: {
    totalLeads: number;
    hotLeads: number;
    wonLeads: number;
    conversionRatePct: number;
    pipelineValueVnd: number;
    wonValueVnd: number;
  };
  aiCost: {
    totalRuns: number;
    completedRuns: number;
    failedRuns: number;
    totalTokens: number;
    totalCostUsd: number;
  };
  channelTotals: {
    impressions: number;
    clicks: number;
    engagements: number;
    ctrPct: number;
    reportedLeads: number;
    reportedConversions: number;
    revenueVnd: number;
    adSpendVnd: number;
    roas: number;
  };
  byChannel: Array<{
    channel: string;
    impressions: number;
    clicks: number;
    engagements: number;
    leadsCount: number;
    conversionsCount: number;
    revenueVnd: number;
    adSpendVnd: number;
  }>;
  experiments: {
    total: number;
    running: number;
    won: number;
  };
}

export class AnalyticsRepository {
  async getOverviewSnapshot(
    workspaceId: string,
    periodDays = 30,
  ): Promise<AnalyticsOverviewSnapshot> {
    const db = getDb();
    const since = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
    const sinceDateStr = since.toISOString().slice(0, 10);

    const [
      [ideaAgg],
      [contentAgg],
      [pubAgg],
      [leadAgg],
      [aiAgg],
      channelRows,
      [expAgg],
    ] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(contentIdeas)
        .where(
          and(
            eq(contentIdeas.workspaceId, workspaceId),
            gte(contentIdeas.createdAt, since),
          ),
        ),
      db
        .select({
          total: sql<number>`count(*)::int`,
          approvedOrPublished: sql<number>`count(*) filter (where ${contentItems.status} in ('approved', 'scheduled', 'published'))::int`,
        })
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, workspaceId),
            gte(contentItems.createdAt, since),
          ),
        ),
      db
        .select({
          published: sql<number>`count(*) filter (where ${publishingJobs.status} = 'published')::int`,
          failed: sql<number>`count(*) filter (where ${publishingJobs.status} = 'failed')::int`,
        })
        .from(publishingJobs)
        .where(
          and(
            eq(publishingJobs.workspaceId, workspaceId),
            gte(publishingJobs.createdAt, since),
          ),
        ),
      db
        .select({
          total: sql<number>`count(*)::int`,
          hot: sql<number>`count(*) filter (where ${leads.qualificationTier} = 'HOT')::int`,
          won: sql<number>`count(*) filter (where ${leads.stage} = 'won')::int`,
          pipelineValueVnd: sql<number>`coalesce(sum(${leads.estimatedValueVnd}) filter (where ${leads.stage} not in ('won', 'lost')), 0)::bigint`,
          wonValueVnd: sql<number>`coalesce(sum(${leads.estimatedValueVnd}) filter (where ${leads.stage} = 'won'), 0)::bigint`,
        })
        .from(leads)
        .where(eq(leads.workspaceId, workspaceId)),
      db
        .select({
          totalRuns: sql<number>`count(*)::int`,
          completedRuns: sql<number>`count(*) filter (where ${agentExecutions.status} = 'completed')::int`,
          failedRuns: sql<number>`count(*) filter (where ${agentExecutions.status} in ('failed', 'timeout', 'cancelled'))::int`,
          totalTokens: sql<number>`coalesce(sum(${agentExecutions.totalTokens}), 0)::bigint`,
          totalCostUsd: sql<number>`coalesce(sum(${agentExecutions.estimatedCostUsd}), 0)::double precision`,
        })
        .from(agentExecutions)
        .where(
          and(
            eq(agentExecutions.workspaceId, workspaceId),
            gte(agentExecutions.createdAt, since),
          ),
        ),
      db
        .select({
          channel: dailyMetrics.channel,
          impressions: sql<number>`coalesce(sum(${dailyMetrics.impressions}), 0)::bigint`,
          clicks: sql<number>`coalesce(sum(${dailyMetrics.clicks}), 0)::bigint`,
          engagements: sql<number>`coalesce(sum(${dailyMetrics.engagements}), 0)::bigint`,
          leadsCount: sql<number>`coalesce(sum(${dailyMetrics.leadsCount}), 0)::bigint`,
          conversionsCount: sql<number>`coalesce(sum(${dailyMetrics.conversionsCount}), 0)::bigint`,
          revenueVnd: sql<number>`coalesce(sum(${dailyMetrics.revenueVnd}), 0)::bigint`,
          adSpendVnd: sql<number>`coalesce(sum(${dailyMetrics.adSpendVnd}), 0)::bigint`,
        })
        .from(dailyMetrics)
        .where(
          and(
            eq(dailyMetrics.workspaceId, workspaceId),
            gte(dailyMetrics.metricDate, sinceDateStr),
          ),
        )
        .groupBy(dailyMetrics.channel),
      db
        .select({
          total: sql<number>`count(*)::int`,
          running: sql<number>`count(*) filter (where ${growthExperiments.status} = 'running')::int`,
          won: sql<number>`count(*) filter (where ${growthExperiments.status} = 'won')::int`,
        })
        .from(growthExperiments)
        .where(eq(growthExperiments.workspaceId, workspaceId)),
    ]);

    const byChannel = channelRows.map((r) => ({
      channel: r.channel,
      impressions: Number(r.impressions),
      clicks: Number(r.clicks),
      engagements: Number(r.engagements),
      leadsCount: Number(r.leadsCount),
      conversionsCount: Number(r.conversionsCount),
      revenueVnd: Number(r.revenueVnd),
      adSpendVnd: Number(r.adSpendVnd),
    }));

    const impressions = byChannel.reduce((s, c) => s + c.impressions, 0);
    const clicks = byChannel.reduce((s, c) => s + c.clicks, 0);
    const engagements = byChannel.reduce((s, c) => s + c.engagements, 0);
    const reportedLeads = byChannel.reduce((s, c) => s + c.leadsCount, 0);
    const reportedConversions = byChannel.reduce(
      (s, c) => s + c.conversionsCount,
      0,
    );
    const revenueVnd = byChannel.reduce((s, c) => s + c.revenueVnd, 0);
    const adSpendVnd = byChannel.reduce((s, c) => s + c.adSpendVnd, 0);

    const totalLeads = Number(leadAgg?.total ?? 0);
    const wonLeads = Number(leadAgg?.won ?? 0);

    return {
      periodDays,
      content: {
        totalIdeas: Number(ideaAgg?.total ?? 0),
        totalContents: Number(contentAgg?.total ?? 0),
        approvedOrPublished: Number(contentAgg?.approvedOrPublished ?? 0),
        publishedJobs: Number(pubAgg?.published ?? 0),
        failedJobs: Number(pubAgg?.failed ?? 0),
      },
      crm: {
        totalLeads,
        hotLeads: Number(leadAgg?.hot ?? 0),
        wonLeads,
        conversionRatePct:
          totalLeads > 0
            ? Number(((wonLeads / totalLeads) * 100).toFixed(1))
            : 0,
        pipelineValueVnd: Number(leadAgg?.pipelineValueVnd ?? 0),
        wonValueVnd: Number(leadAgg?.wonValueVnd ?? 0),
      },
      aiCost: {
        totalRuns: Number(aiAgg?.totalRuns ?? 0),
        completedRuns: Number(aiAgg?.completedRuns ?? 0),
        failedRuns: Number(aiAgg?.failedRuns ?? 0),
        totalTokens: Number(aiAgg?.totalTokens ?? 0),
        totalCostUsd: Number(Number(aiAgg?.totalCostUsd ?? 0).toFixed(4)),
      },
      channelTotals: {
        impressions,
        clicks,
        engagements,
        ctrPct:
          impressions > 0
            ? Number(((clicks / impressions) * 100).toFixed(2))
            : 0,
        reportedLeads,
        reportedConversions,
        revenueVnd,
        adSpendVnd,
        roas:
          adSpendVnd > 0 ? Number((revenueVnd / adSpendVnd).toFixed(2)) : 0,
      },
      byChannel,
      experiments: {
        total: Number(expAgg?.total ?? 0),
        running: Number(expAgg?.running ?? 0),
        won: Number(expAgg?.won ?? 0),
      },
    };
  }

  async listDailyMetrics(
    workspaceId: string,
    limit = 60,
  ): Promise<DailyMetricRow[]> {
    const db = getDb();
    return db
      .select()
      .from(dailyMetrics)
      .where(eq(dailyMetrics.workspaceId, workspaceId))
      .orderBy(desc(dailyMetrics.metricDate), desc(dailyMetrics.updatedAt))
      .limit(limit);
  }

  async upsertDailyMetric(
    values: typeof dailyMetrics.$inferInsert,
  ): Promise<DailyMetricRow> {
    const db = getDb();
    const [row] = await db
      .insert(dailyMetrics)
      .values(values)
      .onConflictDoUpdate({
        target: [
          dailyMetrics.workspaceId,
          dailyMetrics.metricDate,
          dailyMetrics.channel,
        ],
        set: {
          impressions: values.impressions,
          clicks: values.clicks,
          engagements: values.engagements,
          leadsCount: values.leadsCount,
          conversionsCount: values.conversionsCount,
          revenueVnd: values.revenueVnd,
          adSpendVnd: values.adSpendVnd,
          source: values.source,
          notes: values.notes,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row!;
  }

  async insertConversionEvent(
    values: typeof conversionEvents.$inferInsert,
  ): Promise<void> {
    const db = getDb();
    await db.insert(conversionEvents).values(values);
  }

  async listReports(
    workspaceId: string,
    limit = 20,
  ): Promise<MarketingReportRow[]> {
    const db = getDb();
    return db
      .select()
      .from(marketingReports)
      .where(eq(marketingReports.workspaceId, workspaceId))
      .orderBy(desc(marketingReports.createdAt))
      .limit(limit);
  }

  async insertReport(
    values: typeof marketingReports.$inferInsert,
  ): Promise<MarketingReportRow> {
    const db = getDb();
    const [row] = await db.insert(marketingReports).values(values).returning();
    return row!;
  }

  async listExperiments(
    workspaceId: string,
    limit = 40,
  ): Promise<GrowthExperimentRow[]> {
    const db = getDb();
    return db
      .select()
      .from(growthExperiments)
      .where(eq(growthExperiments.workspaceId, workspaceId))
      .orderBy(desc(growthExperiments.updatedAt))
      .limit(limit);
  }

  async insertExperiment(
    values: typeof growthExperiments.$inferInsert,
  ): Promise<GrowthExperimentRow> {
    const db = getDb();
    const [row] = await db.insert(growthExperiments).values(values).returning();
    return row!;
  }

  async updateExperiment(
    workspaceId: string,
    experimentId: string,
    patch: Partial<typeof growthExperiments.$inferInsert>,
  ): Promise<GrowthExperimentRow | null> {
    const db = getDb();
    const [updated] = await db
      .update(growthExperiments)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(
          eq(growthExperiments.workspaceId, workspaceId),
          eq(growthExperiments.id, experimentId),
        ),
      )
      .returning();
    return updated ?? null;
  }
}
