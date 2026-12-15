import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { decryptSecret } from "@/core/security/encryption";
import { getDb } from "@/database";
import { platformIntegrations, seoKeywords } from "@/database/schema";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import {
  resolveGoogleAccessToken,
  type GoogleCredentialPayload,
} from "@/modules/integrations/google-oauth";

export interface GscQueryRow {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscPageRow {
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscKpiSummary {
  periodDays: number;
  totalClicks: number;
  totalImpressions: number;
  avgCtr: number;
  avgPosition: number;
  prevClicks: number | null;
  prevImpressions: number | null;
  clicksDeltaPct: number | null;
  impressionsDeltaPct: number | null;
  lowCtrOpportunities: Array<{
    query: string;
    impressions: number;
    clicks: number;
    ctr: number;
    position: number;
  }>;
}

export interface GscInsightsResult {
  source: "gsc_live" | "workspace_seo_db" | "not_connected";
  siteUrl: string | null;
  topQueries: GscQueryRow[];
  topPages?: GscPageRow[];
  summary?: GscKpiSummary;
  quickWins: Array<{
    query: string;
    impressions: number;
    position: number;
    ctr: number;
  }>;
  note: string;
}

export function computeGscKpiSummary(params: {
  periodDays: number;
  topQueries: GscQueryRow[];
  currentTotals?: {
    clicks?: number;
    impressions?: number;
    ctr?: number;
    position?: number;
  } | null;
  previousTotals?: {
    clicks?: number;
    impressions?: number;
  } | null;
}): GscKpiSummary {
  const fallbackClicks = params.topQueries.reduce((acc, q) => acc + q.clicks, 0);
  const fallbackImpressions = params.topQueries.reduce(
    (acc, q) => acc + q.impressions,
    0,
  );
  const totalClicks =
    typeof params.currentTotals?.clicks === "number"
      ? Math.round(params.currentTotals.clicks)
      : fallbackClicks;
  const totalImpressions =
    typeof params.currentTotals?.impressions === "number"
      ? Math.round(params.currentTotals.impressions)
      : fallbackImpressions;
  const avgCtr =
    typeof params.currentTotals?.ctr === "number"
      ? Number((params.currentTotals.ctr * 100).toFixed(2))
      : totalImpressions > 0
        ? Number(((totalClicks / totalImpressions) * 100).toFixed(2))
        : 0;
  const avgPosition =
    typeof params.currentTotals?.position === "number"
      ? Number(params.currentTotals.position.toFixed(1))
      : params.topQueries.length > 0
        ? Number(
            (
              params.topQueries.reduce((acc, q) => acc + q.position, 0) /
              params.topQueries.length
            ).toFixed(1),
          )
        : 0;

  const prevClicks =
    typeof params.previousTotals?.clicks === "number"
      ? Math.round(params.previousTotals.clicks)
      : null;
  const prevImpressions =
    typeof params.previousTotals?.impressions === "number"
      ? Math.round(params.previousTotals.impressions)
      : null;

  const clicksDeltaPct =
    prevClicks !== null && prevClicks > 0
      ? Number((((totalClicks - prevClicks) / prevClicks) * 100).toFixed(1))
      : null;
  const impressionsDeltaPct =
    prevImpressions !== null && prevImpressions > 0
      ? Number(
          (
            ((totalImpressions - prevImpressions) / prevImpressions) *
            100
          ).toFixed(1),
        )
      : null;

  const lowCtrOpportunities = params.topQueries
    .filter((q) => q.impressions >= 30 && q.ctr < 1.5)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 6);

  return {
    periodDays: params.periodDays,
    totalClicks,
    totalImpressions,
    avgCtr,
    avgPosition,
    prevClicks,
    prevImpressions,
    clicksDeltaPct,
    impressionsDeltaPct,
    lowCtrOpportunities,
  };
}

function formatIsoDateDaysAgo(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/**
 * Queries real Google Search Console Search Analytics API when a LIVE GSC integration
 * is connected in `platform_integrations`. Otherwise transparently falls back to
 * workspace's stored `seo_keywords` table (never fabricates fake GSC metrics).
 */
export async function readWorkspaceGscInsights(params: {
  workspaceId: string;
  days?: number;
  limit?: number;
}): Promise<GscInsightsResult> {
  const db = getDb();
  const days = Math.min(90, Math.max(7, params.days ?? 28));
  const limit = Math.min(25, Math.max(1, params.limit ?? 15));

  const [gscIntegration] = await db
    .select()
    .from(platformIntegrations)
    .where(
      and(
        eq(platformIntegrations.workspaceId, params.workspaceId),
        eq(platformIntegrations.platform, "gsc"),
        eq(platformIntegrations.status, "active"),
      ),
    )
    .orderBy(desc(platformIntegrations.updatedAt))
    .limit(1);

  if (
    gscIntegration &&
    gscIntegration.mode === "live" &&
    gscIntegration.encryptedCredentials
  ) {
    try {
      const decrypted = JSON.parse(
        decryptSecret(
          gscIntegration.encryptedCredentials,
          getEnv().ENCRYPTION_MASTER_KEY,
        ),
      ) as GoogleCredentialPayload;
      const accessToken = await resolveGoogleAccessToken(
        decrypted,
        "https://www.googleapis.com/auth/webmasters.readonly",
      );
      const rawSiteUrl = gscIntegration.accountIdentifier.trim();
      const siteUrl =
        rawSiteUrl.startsWith("http://") ||
        rawSiteUrl.startsWith("https://") ||
        rawSiteUrl.startsWith("sc-domain:")
          ? rawSiteUrl
          : `sc-domain:${rawSiteUrl}`;

      if (accessToken && siteUrl) {
        const endpoint = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
        const dateRange = {
          startDate: formatIsoDateDaysAgo(days),
          endDate: formatIsoDateDaysAgo(1),
        };
        const prevDateRange = {
          startDate: formatIsoDateDaysAgo(days * 2),
          endDate: formatIsoDateDaysAgo(days + 1),
        };
        const headers = {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        };
        const [res, pageRes, currentTotalsRes, prevTotalsRes] =
          await Promise.all([
            fetch(endpoint, {
              method: "POST",
              headers,
              body: JSON.stringify({
                ...dateRange,
                dimensions: ["query"],
                rowLimit: limit,
              }),
              signal: AbortSignal.timeout(12_000),
            }),
            fetch(endpoint, {
              method: "POST",
              headers,
              body: JSON.stringify({
                ...dateRange,
                dimensions: ["page"],
                rowLimit: Math.min(12, limit),
              }),
              signal: AbortSignal.timeout(12_000),
            }).catch(() => null),
            fetch(endpoint, {
              method: "POST",
              headers,
              body: JSON.stringify({
                ...dateRange,
                rowLimit: 1,
              }),
              signal: AbortSignal.timeout(12_000),
            }).catch(() => null),
            fetch(endpoint, {
              method: "POST",
              headers,
              body: JSON.stringify({
                ...prevDateRange,
                rowLimit: 1,
              }),
              signal: AbortSignal.timeout(12_000),
            }).catch(() => null),
          ]);

        if (res.ok) {
          const json = (await res.json()) as {
            rows?: Array<{
              keys?: string[];
              clicks?: number;
              impressions?: number;
              ctr?: number;
              position?: number;
            }>;
          };

          let topPages: GscPageRow[] = [];
          if (pageRes?.ok) {
            const pageJson = (await pageRes.json().catch(() => null)) as {
              rows?: Array<{
                keys?: string[];
                clicks?: number;
                impressions?: number;
                ctr?: number;
                position?: number;
              }>;
            } | null;
            topPages = (pageJson?.rows ?? [])
              .map((r) => ({
                page: r.keys?.[0] ?? "",
                clicks: Math.round(r.clicks ?? 0),
                impressions: Math.round(r.impressions ?? 0),
                ctr: Number(((r.ctr ?? 0) * 100).toFixed(2)),
                position: Number((r.position ?? 0).toFixed(1)),
              }))
              .filter((r) => r.page.length > 0);
          }

          const topQueries: GscQueryRow[] = (json.rows ?? [])
            .map((r) => ({
              query: r.keys?.[0] ?? "",
              clicks: Math.round(r.clicks ?? 0),
              impressions: Math.round(r.impressions ?? 0),
              ctr: Number(((r.ctr ?? 0) * 100).toFixed(2)),
              position: Number((r.position ?? 0).toFixed(1)),
            }))
            .filter((r) => r.query.length > 0);

          let currentTotals: {
            clicks?: number;
            impressions?: number;
            ctr?: number;
            position?: number;
          } | null = null;
          if (currentTotalsRes?.ok) {
            const ctJson = (await currentTotalsRes.json().catch(() => null)) as {
              rows?: Array<{
                clicks?: number;
                impressions?: number;
                ctr?: number;
                position?: number;
              }>;
            } | null;
            currentTotals = ctJson?.rows?.[0] ?? null;
          }

          let previousTotals: {
            clicks?: number;
            impressions?: number;
          } | null = null;
          if (prevTotalsRes?.ok) {
            const ptJson = (await prevTotalsRes.json().catch(() => null)) as {
              rows?: Array<{
                clicks?: number;
                impressions?: number;
              }>;
            } | null;
            previousTotals = ptJson?.rows?.[0] ?? null;
          }

          const summary = computeGscKpiSummary({
            periodDays: days,
            topQueries,
            currentTotals,
            previousTotals,
          });

          const quickWins = topQueries
            .filter((q) => q.position >= 4 && q.position <= 15 && q.impressions >= 20)
            .sort((a, b) => b.impressions - a.impressions)
            .slice(0, 8)
            .map((q) => ({
              query: q.query,
              impressions: q.impressions,
              position: q.position,
              ctr: q.ctr,
            }));

          return {
            source: "gsc_live",
            siteUrl,
            topQueries,
            topPages,
            summary,
            quickWins,
            note: `Dữ liệu thật từ Google Search Console (${days} ngày gần nhất, ${topQueries.length} từ khóa, ${topPages.length} trang đích).`,
          };
        }

        logger.warn("GSC Live API returned non-OK status", {
          workspaceId: params.workspaceId,
          status: res.status,
        });
      }
    } catch (err) {
      logger.warn("Failed to query live GSC API, falling back to workspace SEO DB", {
        workspaceId: params.workspaceId,
        err,
      });
    }
  }

  // Transparent fallback: use real workspace SEO keywords stored in PostgreSQL
  const keywordRows = await db
    .select({
      keyword: seoKeywords.keyword,
      priority: seoKeywords.priority,
    })
    .from(seoKeywords)
    .where(eq(seoKeywords.workspaceId, params.workspaceId))
    .orderBy(desc(seoKeywords.updatedAt))
    .limit(limit);

  if (keywordRows.length > 0) {
    return {
      source: "workspace_seo_db",
      siteUrl: gscIntegration?.accountIdentifier ?? null,
      topQueries: keywordRows.map((k) => ({
        query: k.keyword,
        clicks: 0,
        impressions: 0,
        ctr: 0,
        position: 0,
      })),
      quickWins: [],
      note: "Chưa có OAuth token GSC LIVE; đang dùng danh sách từ khóa mục tiêu từ Trung tâm SEO của workspace.",
    };
  }

  return {
    source: "not_connected",
    siteUrl: gscIntegration?.accountIdentifier ?? null,
    topQueries: [],
    quickWins: [],
    note: "Chưa kết nối Google Search Console LIVE. Vào /social-accounts -> Thêm kết nối Google Search Console (LIVE OAuth Token) để AI SEO đọc dữ liệu thứ hạng thật.",
  };
}
