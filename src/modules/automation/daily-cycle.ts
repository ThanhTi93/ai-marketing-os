import "server-only";
import { and, eq } from "drizzle-orm";
import { hasPermission } from "@/config/permissions";
import { reportAgentHandoff } from "@/core/agent-engine/live-telemetry";
import { ConflictError, ForbiddenError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { getDb } from "@/database";
import {
  aiAgents,
  platformIntegrations,
  type WorkflowStepLog,
} from "@/database/schema";
import type { RunDailyCycleInput } from "@/modules/analytics/schemas";
import { AnalyticsService } from "@/modules/analytics/service";
import { AgentService } from "@/modules/agents/service";
import { readWorkspaceGscInsights } from "@/modules/integrations/gsc-reader";
import { syncWebsiteCmsCollections } from "@/modules/integrations/website-cms-sync";
import { buildAgentLearningPlan } from "@/modules/knowledge/agent-curriculum";
import { KnowledgeService } from "@/modules/knowledge/service";
import { crawlWebsiteSitemapToDigest } from "@/modules/knowledge/sitemap-crawler";
import {
  scanPublicChannelUrl,
  synthesizeBusinessProfileSuggestion,
} from "@/modules/knowledge/url-analyzer";
import { fetchWebKnowledgeDigest } from "@/modules/knowledge/web-learning";
import { createMarketingService } from "@/modules/marketing/service";
import { renderVerticalMp4Video } from "@/modules/video-studio/renderer";
import type { RequestActor } from "@/types/auth";
import { AutomationRepository } from "./repository";

/**
 * Per-workspace in-process concurrency guard to prevent overlapping
 * Auto-Pilot runs from racing on Knowledge Base upserts or duplicate content creation.
 */
const activeWorkspaceCycles = new Set<string>();

function actorIdOf(actor: RequestActor): string {
  return actor.type === "user" ? actor.userId : actor.serviceAccountId;
}

function normalizeHostKey(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase().slice(0, 100);
  }
}

export interface DailyCycleResult {
  workflowRunId: string;
  status: "completed" | "partial";
  brandName: string;
  steps: WorkflowStepLog[];
  artifacts: {
    websiteRefreshed: boolean;
    webArticlesLearned: number;
    expiredDocsArchived: number;
    researchId: string | null;
    ideasCreated: number;
    contentId: string | null;
    contentReviewScore: number | null;
    contentReviewVerdict: string | null;
    reportId: string | null;
    experimentsCreated: number;
  };
}

/**
 * 1-Click Auto-Pilot Daily Cycle Runner (v2 — Tiered Memory + Smart Upsert):
 * 0. Hygiene: Archive expired TTL knowledge docs & acquire per-workspace lock.
 * 1a. Optional Website refresh -> Smart Upsert into canonical `company-core-knowledge` (curated, 30d TTL).
 * 1b. Internet Web Learning -> Smart Upsert into isolated `web-intelligence` KB (department=Intelligence, web_unverified, 14d TTL).
 * 2. AI Market Researcher
 * 3. AI Idea Generator (deduplicated)
 * 4. AI Content Writer + 100-Point Quality Gate Review (stops at Human Approval Gate — NEVER auto-publishes!)
 * 5. Optional AI Growth Optimizer Daily Report
 */
export async function runAutoPilotDailyCycle(params: {
  actor: RequestActor;
  actorPermissions: readonly string[];
  workspaceId: string;
  input: RunDailyCycleInput;
  correlationId: string;
}): Promise<DailyCycleResult> {
  if (
    !hasPermission(params.actorPermissions, "agents:execute") ||
    !hasPermission(params.actorPermissions, "content:write")
  ) {
    throw new ForbiddenError(
      "Cần quyền agents:execute và content:write để chạy Chu kỳ Tự động (Auto-Pilot).",
    );
  }

  if (activeWorkspaceCycles.has(params.workspaceId)) {
    throw new ConflictError(
      "Một chu kỳ Auto-Pilot khác đang chạy cho workspace này. Vui lòng đợi hoàn tất để tránh xung đột dữ liệu.",
    );
  }
  activeWorkspaceCycles.add(params.workspaceId);

  const autoRepo = new AutomationRepository();
  let createdRunId: string | null = null;

  try {
    const kbService = new KnowledgeService();
    const marketingService = createMarketingService();
    const analyticsService = new AnalyticsService();

    // Distributed DB-backed concurrency guard (protects multi-instance / serverless deployments)
    const recentRuns = await autoRepo
      .listWorkflowRuns(params.workspaceId, 10)
      .catch(() => []);
    const tenMinsAgo = Date.now() - 10 * 60 * 1000;
    const activeDbRun = recentRuns.find(
      (r) =>
        r.workflowSlug === "autopilot-daily-cycle" &&
        r.status === "running" &&
        r.startedAt.getTime() > tenMinsAgo,
    );
    if (activeDbRun) {
      throw new ConflictError(
        "Một chu kỳ Auto-Pilot khác đang chạy trong cơ sở dữ liệu cho workspace này. Vui lòng đợi hoàn tất.",
      );
    }

    // Hygiene: archive expired TTL documents before agents start retrieving context
    const expiredDocsArchived = await kbService
      .cleanupExpiredKnowledge(params.workspaceId)
      .catch(() => 0);

    const profile = await kbService.getBusinessProfile(params.workspaceId, {
      bypassCache: true,
    });
    const brandName = profile.brand?.name?.trim() || "Doanh nghiệp";
    const websiteUrl = profile.brand?.websiteUrl ?? null;
    const activeOfferings = profile.offerings.filter((o) => o.status === "active");
    const featuredOffering =
      activeOfferings.length > 0
        ? activeOfferings[new Date().getDate() % activeOfferings.length]
        : null;
    const focusTopic =
      params.input.focusTopic?.trim() ||
      (featuredOffering
        ? `Giới thiệu sản phẩm ${featuredOffering.sku ? `[${featuredOffering.sku}] ` : ""}${featuredOffering.name} của ${brandName} (kết hợp Kho Sản phẩm & Kho Tri thức)`
        : `Kế hoạch tăng trưởng & nội dung chuyển đổi cho ${brandName} (${profile.brand?.industry || "đa kênh"})`);

    const steps: WorkflowStepLog[] = [];
    const artifacts: DailyCycleResult["artifacts"] = {
      websiteRefreshed: false,
      webArticlesLearned: 0,
      expiredDocsArchived,
      researchId: null,
      ideasCreated: 0,
      contentId: null,
      contentReviewScore: null,
      contentReviewVerdict: null,
      reportId: null,
      experimentsCreated: 0,
    };

    const { run } = await autoRepo.createWorkflowRun({
      workspaceId: params.workspaceId,
      workflowDefinitionId: null,
      workflowSlug: "autopilot-daily-cycle",
      triggerSource: params.actor.type === "user" ? "manual" : "n8n_schedule",
      externalExecutionId: null,
      idempotencyKey: null,
      status: "running",
      currentStep: "start",
      stepLogs: [],
      summary: {
        focusTopic,
        channel: params.input.channel,
        desiredIdeasCount: params.input.desiredIdeasCount,
        expiredDocsArchived,
      },
      correlationId: params.correlationId,
    });
    createdRunId = run.id;

    const pushStep = async (log: WorkflowStepLog) => {
      steps.push(log);
      await autoRepo.updateWorkflowRun({
        workspaceId: params.workspaceId,
        runId: run.id,
        currentStep: log.step,
        appendStepLog: log,
      });
    };

    const markStepActive = async (stepKey: string) => {
      await autoRepo
        .updateWorkflowRun({
          workspaceId: params.workspaceId,
          runId: run.id,
          currentStep: stepKey,
        })
        .catch(() => {});
    };

    // Polite pacing between consecutive LLM steps to avoid hitting Gemini Free Tier RPM bursts
    const paceBetweenAiSteps = async () => {
      if (process.env.NODE_ENV !== "test") {
        await new Promise((r) => setTimeout(r, 1500));
      }
    };

    let hadError = false;
    let dailyGscBrief = "";
    let dailyCmsSyncNote = "";

    // Steps 1a & 1b (Independent I/O): run Website Sync + Internet Web Learning IN PARALLEL!
    const runWebsiteSync = async () => {
      if (!params.input.refreshWebsiteUrl || !websiteUrl) return;
      await markStepActive("refresh_website");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const scan = await scanPublicChannelUrl("website", websiteUrl);
        let upsertSummary = "";
        if (scan.status === "ok") {
          const suggestion = synthesizeBusinessProfileSuggestion([scan]);
          const coreKb = await kbService.ensureNamedKnowledgeBase(
            params.workspaceId,
            {
              slug: "company-core-knowledge",
              name: "Tri thức Cốt lõi Doanh nghiệp",
              category: "company",
              description:
                "Tài liệu chính thức của doanh nghiệp, bảng giá, chính sách và bản đồng bộ từ Website chính.",
            },
          );
          const upsertRes = await kbService.upsertKnowledgeDocument(
            params.actor,
            params.workspaceId,
            {
              knowledgeBaseId: coreKb.id,
              title: `[Website Sync] ${suggestion.name || brandName}`,
              sourceType: "website_import",
              content: suggestion.knowledgeDocContent,
              tags: ["auto-pilot", "website"],
              scope: "global",
              trustTier: "curated",
              confidenceScore: 82,
              sourceKey: `website:${normalizeHostKey(scan.finalUrl)}`,
              expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            },
            params.correlationId,
          );
          artifacts.websiteRefreshed = upsertRes.action !== "skipped";
          upsertSummary =
            upsertRes.action === "skipped"
              ? "Nội dung không đổi (bỏ qua ghi trùng)."
              : upsertRes.action === "updated"
                ? `Đã cập nhật phiên bản v${upsertRes.version}.`
                : "Đã nạp tài liệu mới.";

          try {
            const sitemapDigest = await crawlWebsiteSitemapToDigest({
              websiteUrl: scan.finalUrl,
              brandName: suggestion.name || brandName,
              maxUrlsToDiscover: 30,
              maxPagesToScan: 5,
            });
            if (sitemapDigest.discoveredUrls.length > 1) {
              await kbService.upsertKnowledgeDocument(
                params.actor,
                params.workspaceId,
                {
                  knowledgeBaseId: coreKb.id,
                  title: sitemapDigest.documentTitle,
                  sourceType: "website_import",
                  content: sitemapDigest.documentContent,
                  tags: ["auto-pilot", "website", "sitemap"],
                  scope: "global",
                  trustTier: "curated",
                  confidenceScore: 85,
                  sourceKey: sitemapDigest.sourceKey,
                  expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
                },
                params.correlationId,
              );
              upsertSummary += ` Đã lập bản đồ Sitemap (${sitemapDigest.discoveredUrls.length} URL, quét sâu ${sitemapDigest.scannedPages.length} trang).`;
            }
          } catch {
            // Non-fatal: homepage sync already succeeded
          }
        }

        // Also sync all public collections from connected Website CMS API (?sync=1)
        try {
          const db = getDb();
          const [cmsIntegration] = await db
            .select({ id: platformIntegrations.id })
            .from(platformIntegrations)
            .where(
              and(
                eq(platformIntegrations.workspaceId, params.workspaceId),
                eq(platformIntegrations.platform, "website_cms"),
                eq(platformIntegrations.mode, "live"),
                eq(platformIntegrations.status, "active"),
              ),
            )
            .limit(1);

          if (cmsIntegration) {
            const cmsRes = await syncWebsiteCmsCollections({
              workspaceId: params.workspaceId,
              integrationId: cmsIntegration.id,
              actor: params.actor,
              correlationId: params.correlationId,
            });
            if (cmsRes.collectionsSynced.length > 0) {
              artifacts.websiteRefreshed = true;
              dailyCmsSyncNote = `Website CMS đồng bộ ${cmsRes.collectionsSynced.length} bảng (${cmsRes.totalRowsSynced} bản ghi)`;
              upsertSummary += ` ${dailyCmsSyncNote}.`;
              reportAgentHandoff({
                workspaceId: params.workspaceId,
                fromSlug: "website-manager",
                fromName: "AI Website Manager",
                toSlug: "marketing-director",
                toName: "AI Marketing Director",
                type: "handoff",
                message: `🔄 ${dailyCmsSyncNote} — đã nạp vào Kho Tri thức!`,
              });
            }
          }
        } catch {
          // Non-fatal: Website CMS API sync error does not block cycle
        }
        await pushStep({
          step: "refresh_website",
          status: scan.status === "ok" ? "completed" : "skipped",
          message:
            scan.status === "ok"
              ? `Đồng bộ ${scan.finalUrl} (${scan.title || "OK"}) — ${upsertSummary}`
              : `Bỏ qua đồng bộ website: ${scan.note}`,
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        await pushStep({
          step: "refresh_website",
          status: "skipped",
          message:
            err instanceof Error ? err.message : "Không thể đồng bộ website.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    };

    const runWebLearning = async () => {
      await markStepActive("web_learning");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const industry =
          profile.brand?.industry?.trim() ||
          params.input.focusTopic?.trim() ||
          brandName;

        const db = getDb();
        const activeAgents = await db
          .select({
            id: aiAgents.id,
            slug: aiAgents.slug,
            name: aiAgents.name,
            role: aiAgents.role,
            department: aiAgents.department,
          })
          .from(aiAgents)
          .where(
            and(
              eq(aiAgents.workspaceId, params.workspaceId),
              eq(aiAgents.status, "active"),
            ),
          );

        const webKb = await kbService.ensureNamedKnowledgeBase(
          params.workspaceId,
          {
            slug: "web-intelligence",
            name: "Tri thức Internet Hàng ngày (Web Intelligence)",
            category: "market",
            description:
              "Kiến thức cập nhật hàng ngày từ Internet theo chuyên môn riêng của từng AI Agent (TTL 14 ngày & lọc prompt injection).",
          },
        );

        // Select a specialized cohort of up to 6 agents per daily cycle (rotating daily across all 18 agents)
        // Always include the channel specialist matching this cycle's channel
        const channelSlugMap: Record<string, string> = {
          facebook: "facebook-manager",
          tiktok: "tiktok-manager",
          website: "website-manager",
          blog: "seo-specialist",
          email: "copywriter",
          zalo: "sales-assistant",
        };
        const prioritySlug = channelSlugMap[params.input.channel] ?? "facebook-manager";
        const dayIndex = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
        const sortedAgents = [...activeAgents].sort((a, b) =>
          a.slug.localeCompare(b.slug),
        );
        const cohort: typeof activeAgents = [];
        const priorityAgent = sortedAgents.find((a) => a.slug === prioritySlug);
        if (priorityAgent) cohort.push(priorityAgent);

        if (sortedAgents.length > 0) {
          const offset = (dayIndex * 5) % sortedAgents.length;
          for (let i = 0; i < sortedAgents.length && cohort.length < 6; i++) {
            const candidate = sortedAgents[(offset + i) % sortedAgents.length]!;
            if (!cohort.some((c) => c.id === candidate.id)) {
              cohort.push(candidate);
            }
          }
        }

        let totalArticles = 0;
        const trainedNames: string[] = [];

        // Fetch specialized web knowledge per agent in parallel (isolated by targetAgentId)
        await Promise.all(
          cohort.map(async (agent) => {
            try {
              const plan = buildAgentLearningPlan({
                agentSlug: agent.slug,
                agentRole: agent.role,
                industry,
              });
              const digest = await fetchWebKnowledgeDigest({
                query: plan.recommendedQuery,
                maxItems: 5,
              });
              if (digest.items.length === 0) return;

              const enrichedContent = [
                `# Tri thức chuyên môn tự học — ${agent.name}`,
                `- Lĩnh vực chuyên sâu: ${plan.specialtyLabel}`,
                `- Mục tiêu nâng cấp công việc: ${plan.upgradeGoal}`,
                "",
                digest.documentContent,
              ].join("\n");

              await kbService.upsertKnowledgeDocument(
                params.actor,
                params.workspaceId,
                {
                  knowledgeBaseId: webKb.id,
                  title: `[${agent.name}] ${plan.recommendedQuery.slice(0, 90)}`,
                  sourceType: "web_learning",
                  content: enrichedContent,
                  tags: ["daily-web-learning", "agent-specialty", agent.slug],
                  scope: "agent",
                  targetDepartment: agent.department,
                  targetAgentId: agent.id,
                  trustTier: "web_unverified",
                  confidenceScore: digest.confidenceScore,
                  sourceKey: `agent-web:${agent.slug}:${digest.sourceKey}`,
                  expiresAt: digest.expiresAt,
                },
                params.correlationId,
              );
              totalArticles += digest.items.length;
              trainedNames.push(agent.name);
            } catch {
              // Individual agent web fetch failure is non-fatal
            }
          }),
        );

        artifacts.webArticlesLearned = totalArticles;

        await pushStep({
          step: "web_learning",
          status: totalArticles > 0 ? "completed" : "skipped",
          message:
            totalArticles > 0
              ? `Đã huấn luyện ${trainedNames.length} AI theo đúng chuyên môn riêng (${totalArticles} bài viết mới): ${trainedNames.join(", ")}.`
              : `Không có bài viết mới từ Internet trong lượt học chuyên môn hôm nay.`,
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        await pushStep({
          step: "web_learning",
          status: "skipped",
          message:
            err instanceof Error
              ? err.message
              : "Bỏ qua bước thu thập tin tức Internet.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    };

    const runGscDailySync = async () => {
      await markStepActive("sync_gsc_daily");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const gsc = await readWorkspaceGscInsights({
          workspaceId: params.workspaceId,
          days: 28,
          limit: 15,
        });
        if (gsc.source !== "gsc_live") {
          await pushStep({
            step: "sync_gsc_daily",
            status: "skipped",
            message: gsc.note,
            startedAt: startedIso,
            completedAt: new Date().toISOString(),
            durationMs: Date.now() - t0,
          });
          return;
        }

        const coreKb = await kbService.ensureNamedKnowledgeBase(
          params.workspaceId,
          {
            slug: "company-core-knowledge",
            name: "Tri thức Cốt lõi Doanh nghiệp",
            category: "company",
            description:
              "Tài liệu chính thức của doanh nghiệp, bảng giá, chính sách và bản đồng bộ từ Website chính.",
          },
        );

        const gscDoc = [
          `# Báo cáo Google Search Console (GSC) 28 ngày gần nhất — ${gsc.siteUrl ?? brandName}`,
          `Cập nhật tự động lúc: ${new Date().toISOString()}`,
          "",
          "## Từ khóa Top Queries:",
          ...gsc.topQueries
            .slice(0, 15)
            .map(
              (q, i) =>
                `${i + 1}. "${q.query}" — ${q.clicks} clicks | ${q.impressions} impressions | CTR ${q.ctr}% | Vị trí TB: ${q.position}`,
            ),
          "",
          "## Cơ hội SEO Quick-Win (Top 4–15, cần đẩy lên Top 1–3):",
          ...(gsc.quickWins.length > 0
            ? gsc.quickWins.map(
                (q, i) =>
                  `${i + 1}. "${q.query}" — Vị trí ${q.position} | ${q.impressions} impressions | CTR ${q.ctr}%`,
              )
            : ["Chưa ghi nhận từ khóa Quick-Win nổi bật trong 28 ngày qua."]),
        ].join("\n");

        await kbService.upsertKnowledgeDocument(
          params.actor,
          params.workspaceId,
          {
            knowledgeBaseId: coreKb.id,
            title: `[GSC Daily] Từ khóa & Quick-Win SEO (${new Date().toISOString().slice(0, 10)})`,
            sourceType: "website_import",
            content: gscDoc,
            tags: ["auto-pilot", "gsc", "seo"],
            scope: "global",
            trustTier: "curated",
            confidenceScore: 90,
            sourceKey: "gsc:daily_insights",
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
          params.correlationId,
        );

        dailyGscBrief =
          gsc.quickWins.length > 0
            ? `GSC Quick-Win (Top 4-15): ${gsc.quickWins
                .slice(0, 5)
                .map((q) => `"${q.query}" (#${q.position})`)
                .join(", ")}`
            : `GSC Top Queries: ${gsc.topQueries
                .slice(0, 5)
                .map((q) => `"${q.query}" (${q.clicks} clicks)`)
                .join(", ")}`;

        reportAgentHandoff({
          workspaceId: params.workspaceId,
          fromSlug: "data-analyst",
          fromName: "AI Data Analyst",
          toSlug: "marketing-director",
          toName: "AI Marketing Director",
          type: "handoff",
          message: `📊 Báo cáo GSC hôm nay: ${gsc.topQueries.length} từ khóa top, ${gsc.quickWins.length} Quick-Win Top 4-15 — gửi Giám đốc lên chiến lược!`,
        });

        await pushStep({
          step: "sync_gsc_daily",
          status: "completed",
          message: `Đã cập nhật dữ liệu GSC (${gsc.topQueries.length} từ khóa, ${gsc.quickWins.length} cơ hội Quick-Win Top 4–15) vào Kho Tri thức và báo cáo Giám đốc.`,
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        await pushStep({
          step: "sync_gsc_daily",
          status: "skipped",
          message:
            err instanceof Error ? err.message : "Bỏ qua đồng bộ GSC hôm nay.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    };

    await Promise.allSettled([
      runWebsiteSync(),
      runGscDailySync(),
      runWebLearning(),
    ]);

    // Step 1d: Daily Hot SEO Keyword Learning + Website SEO Action Plan
    let dailySeoPlanSummary = "";
    if (
      process.env.NODE_ENV !== "test" &&
      (websiteUrl || dailyCmsSyncNote || dailyGscBrief)
    ) {
      await markStepActive("seo_daily_plan");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const agentSvc = new AgentService();
        const db = getDb();
        const wsAgents = await db
          .select({ id: aiAgents.id, slug: aiAgents.slug, status: aiAgents.status })
          .from(aiAgents)
          .where(eq(aiAgents.workspaceId, params.workspaceId));

        const trendAgent = wsAgents.find(
          (a) => a.slug === "trend-hunter" && a.status === "active",
        );
        const seoAgent = wsAgents.find(
          (a) => a.slug === "seo-specialist" && a.status === "active",
        );

        let hotTrendText = "";
        if (trendAgent) {
          const trendExec = await agentSvc
            .executeAgent({
              actor: params.actor,
              actorPermissions: params.actorPermissions,
              workspaceId: params.workspaceId,
              agentId: trendAgent.id,
              input: {
                input: {
                  prompt: `Tìm 5 từ khóa và chủ đề SEO đang được tìm kiếm nhiều nhất hiện nay trong ngành "${profile.brand?.industry || brandName}" (dùng web_news_search và knowledge_base_search). Chỉ giữ từ khóa có nhu cầu tìm kiếm thật, phù hợp sản phẩm/dịch vụ của ${brandName}.`,
                  goal: `Săn từ khóa SEO hot hôm nay cho ${brandName}`,
                },
              },
              correlationId: params.correlationId,
            })
            .catch(() => null);
          if (trendExec?.execution.status === "completed") {
            const out = trendExec.execution.outputPayload as Record<
              string,
              unknown
            > | null;
            hotTrendText =
              (typeof out?.summary === "string" && out.summary) ||
              trendExec.execution.decisionSummary ||
              "";
            reportAgentHandoff({
              workspaceId: params.workspaceId,
              fromSlug: "trend-hunter",
              fromName: "AI Trend Hunter",
              toSlug: "seo-specialist",
              toName: "AI SEO Specialist",
              type: "handoff",
              message: `🔥 Đã săn được từ khóa SEO hot hôm nay — chuyển SEO Specialist lọc từ khóa & đối chiếu Sitemap/GSC!`,
            });
          }
        }

        if (seoAgent) {
          await paceBetweenAiSteps();
          const seoExec = await agentSvc
            .executeAgent({
              actor: params.actor,
              actorPermissions: params.actorPermissions,
              workspaceId: params.workspaceId,
              agentId: seoAgent.id,
              input: {
                input: {
                  prompt: [
                    `Lập Kế hoạch SEO Website ngày hôm nay cho ${brandName}:`,
                    "1. Gọi website_sitemap_reader kiểm tra URL hiện có để tránh trùng.",
                    "2. Gọi gsc_analytics_reader xem từ khóa Quick-Win Top 4-15.",
                    dailyGscBrief ? `Dữ liệu GSC hôm nay: ${dailyGscBrief}` : "",
                    hotTrendText ? `Từ khóa hot từ mạng: ${hotTrendText}` : "",
                    "3. Chốt 1 việc tối ưu bài cũ (Quick-Win) + 3 chủ đề bài SEO mới (từ khóa chính, Search Intent, Internal Link).",
                  ]
                    .filter(Boolean)
                    .join("\n"),
                  goal: `Kế hoạch tăng SEO Website ngày ${new Date().toISOString().slice(0, 10)}`,
                },
              },
              correlationId: params.correlationId,
            })
            .catch(() => null);

          if (seoExec?.execution.status === "completed") {
            const out = seoExec.execution.outputPayload as Record<
              string,
              unknown
            > | null;
            dailySeoPlanSummary =
              (typeof out?.summary === "string" && out.summary) ||
              seoExec.execution.decisionSummary ||
              "";

            const coreKb = await kbService.ensureNamedKnowledgeBase(
              params.workspaceId,
              {
                slug: "company-core-knowledge",
                name: "Tri thức Cốt lõi Doanh nghiệp",
                category: "company",
                description:
                  "Tài liệu chính thức của doanh nghiệp, bảng giá, chính sách và bản đồng bộ từ Website chính.",
              },
            );
            await kbService.upsertKnowledgeDocument(
              params.actor,
              params.workspaceId,
              {
                knowledgeBaseId: coreKb.id,
                title: `[SEO Plan Daily] Kế hoạch SEO Website (${new Date().toISOString().slice(0, 10)})`,
                sourceType: "website_import",
                content: [
                  `# Kế hoạch SEO Website ngày ${new Date().toISOString().slice(0, 10)}`,
                  hotTrendText ? `## Từ khóa hot từ mạng:\n${hotTrendText}` : "",
                  dailyGscBrief ? `## Dữ liệu GSC:\n${dailyGscBrief}` : "",
                  `## Đề xuất từ AI SEO Specialist:\n${dailySeoPlanSummary}\n${JSON.stringify(out ?? {}).slice(0, 2500)}`,
                ]
                  .filter(Boolean)
                  .join("\n\n"),
                tags: ["auto-pilot", "seo-plan", "website"],
                scope: "global",
                trustTier: "curated",
                confidenceScore: 90,
                sourceKey: "seo:daily_plan",
                expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
              },
              params.correlationId,
            );

            reportAgentHandoff({
              workspaceId: params.workspaceId,
              fromSlug: "seo-specialist",
              fromName: "AI SEO Specialist",
              toSlug: "marketing-director",
              toName: "AI Marketing Director",
              type: "handoff",
              message: `🎯 Đã lập Kế hoạch SEO ngày (từ khóa hot + GSC + Sitemap) — báo cáo Giám đốc!`,
            });
          }
        }

        // Also ensure Idea Center receives 3 daily Website SEO ideas even when main channel is facebook/tiktok
        let seoIdeasCount = 0;
        if (params.input.channel !== "website" && (dailySeoPlanSummary || hotTrendText || dailyGscBrief)) {
          await paceBetweenAiSteps();
          const seoIdeasRes = await marketingService
            .generateIdeas({
              actor: params.actor,
              actorPermissions: params.actorPermissions,
              workspaceId: params.workspaceId,
              input: {
                topic: `Kế hoạch SEO Website hôm nay cho ${brandName} (CHỈ đặt channel="website"): ${dailySeoPlanSummary || hotTrendText || dailyGscBrief}`,
                desiredCount: 3,
              },
              correlationId: params.correlationId,
            })
            .catch(() => null);
          if (seoIdeasRes?.ideas.length) {
            seoIdeasCount = seoIdeasRes.ideas.length;
            artifacts.ideasCreated += seoIdeasCount;
          }
        }

        await pushStep({
          step: "seo_daily_plan",
          status:
            dailySeoPlanSummary || hotTrendText ? "completed" : "skipped",
          message:
            dailySeoPlanSummary || hotTrendText
              ? `Đã tự học từ khóa SEO hot trên mạng, đối chiếu Sitemap/GSC và lập kế hoạch SEO ngày${seoIdeasCount > 0 ? ` (+${seoIdeasCount} ý tưởng Website SEO vào Idea Center)` : ""}.`
              : "Bỏ qua bước lập kế hoạch SEO ngày (AI Trend/SEO đang bận hoặc ngủ).",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        await pushStep({
          step: "seo_daily_plan",
          status: "skipped",
          message:
            err instanceof Error
              ? err.message
              : "Bỏ qua lập kế hoạch SEO ngày.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    }

    // Step 2: AI Market Research
    {
      await markStepActive("market_research");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const research = await marketingService.runResearch({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          input: {
            topic: focusTopic,
            marketSegment: profile.brand?.industry || "Đa ngành",
            context: profile.brand?.description?.slice(0, 1500) || undefined,
          },
          correlationId: params.correlationId,
        });
        artifacts.researchId = research.research.id;
        reportAgentHandoff({
          workspaceId: params.workspaceId,
          fromSlug: "market-researcher",
          fromName: "AI Market Researcher",
          toSlug: "idea-generator",
          toName: "AI Idea Generator",
          type: "handoff",
          message: `Đã xong nghiên cứu "${research.research.topic.slice(0, 60)}". Chuyển bạn sinh 5 ý tưởng!`,
        });
        await pushStep({
          step: "market_research",
          status: "completed",
          message: `AI Market Researcher hoàn tất: ${research.research.topic}`,
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        hadError = true;
        await pushStep({
          step: "market_research",
          status: "failed",
          message:
            err instanceof Error
              ? err.message
              : "Lỗi chạy nghiên cứu thị trường.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    }

    // Step 3: AI Idea Generation (Strictly scoped to the user's selected channel!)
    await paceBetweenAiSteps();
    let topIdeaTitle: string | null = null;
    let topIdeaId: string | undefined;
    const channelLabelMap = {
      facebook: "bài đăng Facebook Fanpage (dạng bài viết đọc + ảnh, TUYỆT ĐỐI KHÔNG phải kịch bản phân cảnh video)",
      tiktok: "video ngắn TikTok / Reels 9:16 (kịch bản phân cảnh 30-45 giây, Hook 3s đầu, lời thoại, chữ nổi)",
      website: "bài viết chuẩn SEO Website / Blog (cấu trúc H1/H2/H3, giải đáp Search Intent, không phải kịch bản video)",
    } as const;
    const selectedChannelLabel = channelLabelMap[params.input.channel];
    {
      await markStepActive("generate_ideas");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const ideasRes = await marketingService.generateIdeas({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          input: {
            topic: `${focusTopic}${params.input.channel === "website" && dailySeoPlanSummary ? ` (Kế hoạch SEO hôm nay: ${dailySeoPlanSummary.slice(0, 300)})` : ""} — CHỈ tạo ý tưởng chuyên biệt cho kênh ${params.input.channel.toUpperCase()}: ${selectedChannelLabel}`,
            desiredCount: params.input.desiredIdeasCount,
          },
          correlationId: params.correlationId,
        });
        artifacts.ideasCreated += ideasRes.ideas.length;
        // Prefer ideas matching the exact requested channel so a TikTok script idea never leaks into a Facebook post!
        const channelMatched = ideasRes.ideas.filter(
          (i) => i.channel.toLowerCase() === params.input.channel,
        );
        const pool = channelMatched.length > 0 ? channelMatched : ideasRes.ideas;
        const best = [...pool].sort((a, b) => b.score - a.score)[0];
        if (best) {
          topIdeaTitle = best.title;
          topIdeaId = best.id;
        }
        reportAgentHandoff({
          workspaceId: params.workspaceId,
          fromSlug: "idea-generator",
          fromName: "AI Idea Generator",
          toSlug: params.input.channel === "tiktok" ? "video-creator" : "content-writer",
          toName: params.input.channel === "tiktok" ? "AI Video Creator" : "AI Content Writer",
          type: "handoff",
          message: `Chọn ý tưởng top kênh ${params.input.channel.toUpperCase()}: "${(topIdeaTitle ?? focusTopic).slice(0, 60)}". Nhờ bạn sản xuất!`,
        });
        await pushStep({
          step: "generate_ideas",
          status: "completed",
          message: `AI Idea Generator tạo ${ideasRes.ideas.length} ý tưởng mới (phát hiện ${ideasRes.duplicatesDetected} trùng lặp).`,
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        hadError = true;
        await pushStep({
          step: "generate_ideas",
          status: "failed",
          message: err instanceof Error ? err.message : "Lỗi sinh ý tưởng.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    }

    // Step 4: AI Content Creation + 100-Point Quality Gate (Stops at Human Approval)
    await paceBetweenAiSteps();
    {
      await markStepActive("content_and_qa");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const created = await marketingService.createContent({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          input: {
            mode: "ai",
            channel: params.input.channel,
            ideaId: topIdeaId,
            title: topIdeaTitle ?? `${brandName} — ${focusTopic.slice(0, 80)}`,
            prompt:
              params.input.channel === "facebook"
                ? `Viết hoàn chỉnh 1 bài đăng Facebook Fanpage chuẩn mobile (2 dòng đầu là Hook thu hút trước nút Xem thêm, đoạn văn ngắn gọn, CTA bình luận/inbox; TUYỆT ĐỐI KHÔNG viết dạng phân cảnh video Cảnh 1/Cảnh 2 hay lời thoại MC) dựa trên ý tưởng: ${topIdeaTitle ?? focusTopic}`
                : params.input.channel === "website"
                  ? `Viết bài chuẩn SEO Website / Blog hoàn chỉnh (H1/H2/H3 rõ ràng, thông tin chuyên sâu, Meta Title/Description, CTA đăng ký tư vấn; TUYỆT ĐỐI KHÔNG viết dạng phân cảnh video) dựa trên ý tưởng: ${topIdeaTitle ?? focusTopic}`
                  : `Viết kịch bản Video ngắn TikTok/Reels 9:16 (Hook 3 giây đầu cực mạnh, 4-5 phân cảnh rõ góc quay, lời thoại tiếng Việt tự nhiên, chữ nổi CapCut, CTA chốt video) dựa trên ý tưởng: ${topIdeaTitle ?? focusTopic}`,
            hook: "",
            body: "",
            cta: "",
            hashtags: [],
            seoMeta: {},
          },
          correlationId: params.correlationId,
        });
        artifacts.contentId = created.item.id;
        const writerFromSlug =
          params.input.channel === "tiktok" ? "video-creator" : "content-writer";
        const writerFromName =
          params.input.channel === "tiktok"
            ? "AI Video Creator"
            : "AI Content Writer";
        const visualBrief =
          "visualBrief" in created ? created.visualBrief : null;
        const seoApplied =
          "seoApplied" in created ? Boolean(created.seoApplied) : false;

        if (seoApplied) {
          reportAgentHandoff({
            workspaceId: params.workspaceId,
            fromSlug: "seo-specialist",
            fromName: "AI SEO Specialist",
            toSlug: writerFromSlug,
            toName: writerFromName,
            type: "handoff",
            message: `Đã tối ưu từ khóa & Search Intent cho "${created.item.title.slice(0, 50)}". Chuyển bạn viết bài chuẩn kênh!`,
          });
        }

        if (visualBrief) {
          reportAgentHandoff({
            workspaceId: params.workspaceId,
            fromSlug: writerFromSlug,
            fromName: writerFromName,
            toSlug: visualBrief.agentSlug,
            toName: visualBrief.agentName,
            type: "handoff",
            message: `Đã viết xong "${created.item.title.slice(0, 55)}". Chuyển bạn thiết kế concept hình ảnh / thumbnail!`,
          });
          reportAgentHandoff({
            workspaceId: params.workspaceId,
            fromSlug: visualBrief.agentSlug,
            fromName: visualBrief.agentName,
            toSlug: "quality-assurance",
            toName: "AI Quality Assurance",
            type: "handoff",
            message: `Đã hoàn tất concept hình ảnh & prompt cho "${created.item.title.slice(0, 55)}". Mời QA chấm điểm Quality Gate!`,
          });
        } else {
          reportAgentHandoff({
            workspaceId: params.workspaceId,
            fromSlug: writerFromSlug,
            fromName: writerFromName,
            toSlug: "quality-assurance",
            toName: "AI Quality Assurance",
            type: "handoff",
            message: `Đã viết xong bản nháp "${created.item.title.slice(0, 60)}". Mời QA chấm điểm Quality Gate!`,
          });
        }

        let review = await marketingService.reviewContent({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          contentId: created.item.id,
          correlationId: params.correlationId,
        });

        // Pro VIP Auto-Revise Loop: if Quality Gate returns REVISE (<85đ), automatically
        // feed issues back to Writer AI and re-evaluate (bounded to max 2 auto-revisions).
        // Isolated try/catch ensures transient revise failures NEVER discard the created draft!
        let autoRevisionsRun = 0;
        let autoReviseNote = "";
        while (
          review.review.finalDecision === "REVISE" &&
          autoRevisionsRun < 2
        ) {
          try {
            reportAgentHandoff({
              workspaceId: params.workspaceId,
              fromSlug: "quality-assurance",
              fromName: "AI Quality Assurance",
              toSlug: "content-writer",
              toName: "AI Content Writer",
              type: "debate",
              message: `🔥 Phản biện vòng #${autoRevisionsRun + 1}: Chỉ đạt ${review.review.totalScore}/100! Yêu cầu viết lại hook/CTA & dẫn chứng.`,
            });
            const revised = await marketingService.reviseContent({
              actor: params.actor,
              actorPermissions: params.actorPermissions,
              workspaceId: params.workspaceId,
              contentId: created.item.id,
              correlationId: params.correlationId,
            });
            autoRevisionsRun++;
            if (revised.review) {
              review = {
                review: revised.review,
                item: revised.item ?? review.item,
              } as typeof review;
            } else {
              break;
            }
          } catch (revErr) {
            autoReviseNote = ` (tạm dừng vòng tự sửa do: ${revErr instanceof Error ? revErr.message.slice(0, 80) : "lỗi kết nối"})`;
            break;
          }
        }

        artifacts.contentReviewScore = review.review.totalScore;
        artifacts.contentReviewVerdict = review.review.finalDecision;

        // Only render a 9:16 MP4 video when the user explicitly selected the TikTok/Video channel!
        // Facebook Page posts & Website SEO articles stay pure text/article format.
        let renderedVideoNote = "";
        if (
          process.env.NODE_ENV !== "test" &&
          params.input.channel === "tiktok"
        ) {
          try {
            const detail = await marketingService.getContentDetail(
              params.workspaceId,
              created.item.id,
            );
            const latestVer = detail.versions[0] ?? created.version;
            const latestTitle = latestVer?.title || created.item.title;
            const rawBody = (latestVer?.body || latestTitle || focusTopic)
              .replace(/\s+/g, " ")
              .trim();
            const sentences = rawBody
              .split(/(?<=[.!?])\s+/)
              .map((s: string) => s.trim())
              .filter((s: string) => s.length >= 12);
            const hookLine =
              latestVer?.hook?.trim() ||
              sentences[0] ||
              `Đừng bỏ qua bí quyết về ${latestTitle.slice(0, 60)}!`;
            const mid1 =
              sentences[1] ||
              rawBody.slice(0, 180) ||
              `Giải pháp thực chiến từ ${brandName}.`;
            const mid2 =
              sentences[2] ||
              rawBody.slice(180, 360) ||
              `Tối ưu hiệu quả và tăng trưởng bền vững cho doanh nghiệp.`;
            const ctaLine =
              latestVer?.cta?.trim() ||
              `Bình luận hoặc nhắn tin ngay cho ${brandName} để nhận tư vấn miễn phí!`;
            const verHashtags = Array.isArray(latestVer?.hashtags)
              ? latestVer.hashtags
              : [];

            const mp4 = await renderVerticalMp4Video({
              workspaceId: params.workspaceId,
              input: {
                title: latestTitle.slice(0, 140),
                platform:
                  params.input.channel === "tiktok" ? "tiktok" : "facebook_reels",
                voiceId: "vi-VN-HoaiMyNeural",
                bgMusicEnabled: true,
                brandName,
                hookFirst3Seconds: hookLine.slice(0, 200),
                caption: `${latestTitle}\n\n${hookLine}`.slice(0, 1200),
                hashtags:
                  verHashtags.length > 0
                    ? verHashtags.slice(0, 10)
                    : ["#tiktok", "#reels", "#marketing"],
                cta: ctaLine.slice(0, 180),
                scenes: [
                  {
                    sceneNumber: 1,
                    durationSec: 4,
                    visualShot: "Hook mở đầu 3 giây",
                    dialogue: hookLine.slice(0, 450),
                    onScreenText: hookLine.slice(0, 90),
                    imageUrl: "",
                  },
                  {
                    sceneNumber: 2,
                    durationSec: 5,
                    visualShot: "Phân tích vấn đề & giải pháp",
                    dialogue: mid1.slice(0, 450),
                    onScreenText: latestTitle.slice(0, 90),
                    imageUrl: "",
                  },
                  {
                    sceneNumber: 3,
                    durationSec: 5,
                    visualShot: "Điểm nổi bật & giá trị",
                    dialogue: mid2.slice(0, 450),
                    onScreenText: mid2.slice(0, 90),
                    imageUrl: "",
                  },
                  {
                    sceneNumber: 4,
                    durationSec: 4,
                    visualShot: "Chốt hành động CTA",
                    dialogue: ctaLine.slice(0, 450),
                    onScreenText: ctaLine.slice(0, 90),
                    imageUrl: "",
                  },
                ],
              },
            });
            renderedVideoNote = ` 🎬 Đã tự dựng xong Video .MP4 9:16 (${mp4.durationSec}s) trong Video Studio!`;
          } catch {
            // Non-fatal: text draft & Quality Gate already succeeded
          }
        }

        reportAgentHandoff({
          workspaceId: params.workspaceId,
          fromSlug: "quality-assurance",
          fromName: "AI Quality Assurance",
          toSlug: "growth-optimizer",
          toName: "AI Growth Optimizer",
          type: review.review.finalDecision === "PASS" ? "approve" : "revise",
          message: `Chốt bài ${review.review.totalScore}/100 (${review.review.finalDecision}). Chuyển Growth Optimizer tổng hợp tăng trưởng!`,
        });

        const seoNote = seoApplied
          ? ` 🔍 AI SEO Specialist đã tối ưu từ khóa & Search Intent.`
          : "";
        const visualNote = visualBrief
          ? ` 🎨 ${visualBrief.agentName} đã thiết kế concept hình ảnh & prompt.`
          : "";
        await pushStep({
          step: "content_and_qa",
          status: "completed",
          message: `Đã tạo bài "${created.item.title}" — Quality Gate: ${review.review.totalScore}/100 (${review.review.finalDecision})${autoRevisionsRun > 0 ? ` sau ${autoRevisionsRun} vòng AI tự chỉnh sửa` : ""}${autoReviseNote}.${seoNote}${visualNote}${renderedVideoNote} Chờ nhân sự phê duyệt tại /content-studio.`,
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        hadError = true;
        await pushStep({
          step: "content_and_qa",
          status: "failed",
          message:
            err instanceof Error
              ? err.message
              : "Lỗi tạo & chấm điểm bài viết.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    }

    // Step 5: Optional AI Growth Report
    if (params.input.generateGrowthReport) {
      await paceBetweenAiSteps();
      await markStepActive("growth_report");
      const startedIso = new Date().toISOString();
      const t0 = Date.now();
      try {
        const reportRes = await analyticsService.generateReport({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          input: {
            period: "daily",
            agentSlug: "growth-optimizer",
            useAi: true,
            focusArea: [focusTopic, dailyCmsSyncNote, dailyGscBrief]
              .filter(Boolean)
              .join(" | ")
              .slice(0, 480),
            autoCreateExperiments: true,
          },
          correlationId: params.correlationId,
        });
        artifacts.reportId = reportRes.report.id;
        artifacts.experimentsCreated = reportRes.createdExperiments.length;
        await pushStep({
          step: "growth_report",
          status: "completed",
          message: `AI Growth Optimizer lập báo cáo tăng trưởng (${reportRes.createdExperiments.length} thử nghiệm mới).`,
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        hadError = true;
        await pushStep({
          step: "growth_report",
          status: "failed",
          message:
            err instanceof Error
              ? err.message
              : "Lỗi tạo báo cáo tăng trưởng.",
          startedAt: startedIso,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
        });
      }
    }

    const finalStatus = hadError ? "needs_manual_review" : "completed";
    await autoRepo.updateWorkflowRun({
      workspaceId: params.workspaceId,
      runId: run.id,
      status: finalStatus,
      currentStep: "done",
      summary: artifacts as unknown as Record<string, unknown>,
    });

    await recordAuditLog({
      workspaceId: params.workspaceId,
      actorType: params.actor.type === "user" ? "user" : "service",
      actorId: actorIdOf(params.actor),
      action: "automation.autopilot_daily_cycle_run",
      resourceType: "workflow_run",
      resourceId: run.id,
      correlationId: params.correlationId,
      metadata: { status: finalStatus, ...artifacts },
    });

    return {
      workflowRunId: run.id,
      status: hadError ? "partial" : "completed",
      brandName,
      steps,
      artifacts,
    };
  } catch (err) {
    if (createdRunId) {
      await autoRepo
        .updateWorkflowRun({
          workspaceId: params.workspaceId,
          runId: createdRunId,
          status: "failed",
          currentStep: "failed",
          summary: {
            error: err instanceof Error ? err.message : "Auto-Pilot gặp lỗi ngoài dự kiến.",
          },
        })
        .catch(() => {});
    }
    throw err;
  } finally {
    activeWorkspaceCycles.delete(params.workspaceId);
  }
}
