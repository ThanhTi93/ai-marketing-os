import "server-only";
import { and, desc, eq, gte } from "drizzle-orm";
import { safeHttpsRequest } from "@/core/security/ssrf";
import { getDb } from "@/database";
import {
  agentExecutions,
  contentItems,
  contentVersions,
  leads,
} from "@/database/schema";
import { readWorkspaceGscInsights } from "@/modules/integrations/gsc-reader";
import { discoverWebsiteSitemapUrls } from "@/modules/knowledge/sitemap-crawler";
import {
  fetchWebKnowledgeDigest,
  sanitizeUntrustedWebText,
} from "@/modules/knowledge/web-learning";

/**
 * Builds workspace-isolated specialist tool callbacks for the AgentExecutor.
 * Every DB query strictly filters by `workspaceId` and returns minimal, safe data.
 */
export function buildSpecialistToolCallbacks(params: {
  workspaceId: string;
  defaultWebsiteUrl?: string | null;
}) {
  const { workspaceId, defaultWebsiteUrl } = params;

  return {
    searchWebNews: async (query: string, maxItems = 5) => {
      const digest = await fetchWebKnowledgeDigest({ query, maxItems });
      return digest.items.map((item) => ({
        title: item.title,
        source: item.source,
        pubDate: item.pubDate,
        link: item.link,
      }));
    },

    readWebsiteSitemap: async (websiteUrl?: string, maxUrls = 20) => {
      const target = websiteUrl?.trim() || defaultWebsiteUrl?.trim() || null;
      if (!target) {
        return {
          websiteUrl: null,
          discoveredUrls: [],
          note: "Chưa có Website URL trong Hồ sơ doanh nghiệp.",
        };
      }
      const res = await discoverWebsiteSitemapUrls(target, maxUrls);
      return {
        websiteUrl: res.websiteUrl,
        discoveredUrls: res.discoveredUrls,
        note: res.note,
      };
    },

    listRecentContents: async (channel?: string, limit = 8) => {
      const db = getDb();
      const conditions = [eq(contentItems.workspaceId, workspaceId)];
      if (channel && channel.trim()) {
        const normChannel =
          channel.trim().toLowerCase() === "website_seo"
            ? "website"
            : channel.trim().toLowerCase();
        conditions.push(eq(contentItems.channel, normChannel));
      }

      const rows = await db
        .select({
          title: contentVersions.title,
          channel: contentItems.channel,
          status: contentItems.status,
          hook: contentVersions.hook,
          updatedAt: contentItems.updatedAt,
        })
        .from(contentItems)
        .innerJoin(
          contentVersions,
          and(
            eq(contentVersions.contentItemId, contentItems.id),
            eq(contentVersions.version, contentItems.currentVersion),
          ),
        )
        .where(and(...conditions))
        .orderBy(desc(contentItems.updatedAt))
        .limit(Math.min(15, Math.max(1, limit)));

      return rows.map((r) => ({
        title: r.title,
        channel: r.channel,
        status: r.status,
        hook: r.hook.slice(0, 140),
        updatedAt: r.updatedAt.toISOString().slice(0, 10),
      }));
    },

    lookupCrmLeads: async (query?: string, limit = 5) => {
      const db = getDb();
      const rows = await db
        .select({
          fullName: leads.fullName,
          stage: leads.stage,
          score: leads.score,
          source: leads.source,
          company: leads.company,
          needSummary: leads.needSummary,
        })
        .from(leads)
        .where(eq(leads.workspaceId, workspaceId))
        .orderBy(desc(leads.score), desc(leads.updatedAt))
        .limit(25);

      const q = query?.trim().toLowerCase() ?? "";
      const filtered = q
        ? rows.filter(
            (r) =>
              r.fullName.toLowerCase().includes(q) ||
              (r.company ?? "").toLowerCase().includes(q) ||
              (r.needSummary ?? "").toLowerCase().includes(q),
          )
        : rows;

      return filtered.slice(0, Math.min(10, Math.max(1, limit))).map((r) => ({
        name: r.fullName,
        stage: r.stage,
        score: r.score,
        source: r.source,
        interest: (r.needSummary || r.company || "").slice(0, 160),
      }));
    },

    readGscInsights: async (days = 28, limit = 15) => {
      return readWorkspaceGscInsights({ workspaceId, days, limit });
    },

    readWebpageContent: async (url: string) => {
      try {
        const res = await safeHttpsRequest(url, {
          method: "GET",
          headers: {
            "User-Agent": "AIMarketingOS-ResearchBot/1.0",
            Accept: "text/html,application/xhtml+xml",
          },
          timeoutMs: 12_000,
          maxResponseBytes: 256 * 1024,
        });
        if (!res.ok) {
          return {
            url,
            ok: false,
            title: "",
            metaDescription: "",
            headings: [],
            excerpt: "",
            note: `Trang trả về HTTP ${res.status}.`,
          };
        }
        const html = res.text;
        const stripTags = (s: string) =>
          sanitizeUntrustedWebText(
            s
              .replace(/<[^>]+>/g, " ")
              .replace(/&nbsp;/gi, " ")
              .replace(/&amp;/gi, "&")
              .replace(/\s+/g, " ")
              .trim(),
          );
        const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
        const metaMatch =
          /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(
            html,
          ) ??
          /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i.exec(
            html,
          );
        const headings: string[] = [];
        const hRegex = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
        let hm: RegExpExecArray | null;
        while ((hm = hRegex.exec(html)) !== null && headings.length < 15) {
          const cleanH = stripTags(hm[2] ?? "");
          if (cleanH.length >= 3) headings.push(`H${hm[1]}: ${cleanH.slice(0, 140)}`);
        }
        const bodyClean = stripTags(
          html
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<noscript[\s\S]*?<\/noscript>/gi, " "),
        );
        return {
          url,
          ok: true,
          title: stripTags(titleMatch?.[1] ?? "").slice(0, 180),
          metaDescription: stripTags(metaMatch?.[1] ?? "").slice(0, 300),
          headings,
          excerpt: bodyClean.slice(0, 2200),
          note: "Đã đọc thành công trang công khai qua HTTPS an toàn.",
        };
      } catch (err) {
        return {
          url,
          ok: false,
          title: "",
          metaDescription: "",
          headings: [],
          excerpt: "",
          note:
            err instanceof Error
              ? err.message
              : "Không thể đọc trang web này.",
        };
      }
    },

    readChannelAnalytics: async (days = 30) => {
      const periodDays = Math.min(90, Math.max(7, Math.round(days)));
      const since = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
      const db = getDb();
      const [contentRows, leadRows, execRows] = await Promise.all([
        db
          .select({
            channel: contentItems.channel,
            status: contentItems.status,
          })
          .from(contentItems)
          .where(
            and(
              eq(contentItems.workspaceId, workspaceId),
              gte(contentItems.createdAt, since),
            ),
          )
          .limit(500),
        db
          .select({
            score: leads.score,
            requiresHumanHandoff: leads.requiresHumanHandoff,
          })
          .from(leads)
          .where(
            and(eq(leads.workspaceId, workspaceId), gte(leads.createdAt, since)),
          )
          .limit(500),
        db
          .select({
            estimatedCostUsd: agentExecutions.estimatedCostUsd,
          })
          .from(agentExecutions)
          .where(
            and(
              eq(agentExecutions.workspaceId, workspaceId),
              gte(agentExecutions.createdAt, since),
            ),
          )
          .limit(1000),
      ]);

      const contentByChannel: Record<
        string,
        { total: number; published: number }
      > = {};
      for (const r of contentRows) {
        const key = r.channel || "other";
        if (!contentByChannel[key]) {
          contentByChannel[key] = { total: 0, published: 0 };
        }
        contentByChannel[key]!.total += 1;
        if (r.status === "published") contentByChannel[key]!.published += 1;
      }

      let hot = 0;
      let warm = 0;
      let pendingHandoffs = 0;
      for (const l of leadRows) {
        if (l.score >= 70) hot += 1;
        else if (l.score >= 40) warm += 1;
        if (l.requiresHumanHandoff) pendingHandoffs += 1;
      }

      const estimatedCostUsd = Number(
        execRows
          .reduce((sum, e) => sum + Number(e.estimatedCostUsd ?? 0), 0)
          .toFixed(4),
      );

      return {
        periodDays,
        contentByChannel,
        leads: {
          total: leadRows.length,
          hot,
          warm,
          pendingHandoffs,
        },
        aiUsage: {
          executions: execRows.length,
          estimatedCostUsd,
        },
      };
    },
  };
}
