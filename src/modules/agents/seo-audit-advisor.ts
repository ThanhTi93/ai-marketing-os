import "server-only";
import { z } from "zod";
import type { ExecutionStepRecord } from "@/core/agent-engine/executor";
import { createAIModelProvider } from "@/core/ai/provider-registry";
import type { AIProviderName } from "@/core/ai/types";
import { decryptSecret } from "@/core/security/encryption";
import { safeHttpsRequest } from "@/core/security/ssrf";
import { getEnv } from "@/lib/env";
import { AgentRepository } from "@/modules/agents/repository";
import {
  readWorkspaceGscInsights,
  type GscKpiSummary,
  type GscPageRow,
  type GscQueryRow,
} from "@/modules/integrations/gsc-reader";
import { inspectWorkspaceWebsiteCmsSchema } from "@/modules/integrations/website-cms-write";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import { discoverWebsiteSitemapUrls } from "@/modules/knowledge/sitemap-crawler";
import { fetchWebKnowledgeDigest } from "@/modules/knowledge/web-learning";

export const seoAuditPlanSchema = z.object({
  executiveSummary: z.string().trim().min(10).max(1500),
  seoHealthScore: z.number().int().min(1).max(100).default(70),
  quickWinOptimizations: z
    .array(
      z.object({
        query: z.string().trim().min(1).max(180),
        currentPosition: z.string().trim().max(50).default("Top 4-15"),
        impressions: z.number().int().min(0).default(0),
        issue: z.string().trim().min(3).max(400),
        concreteFix: z.string().trim().min(5).max(600),
        suggestedTitleOrMeta: z.string().trim().max(300).default(""),
      }),
    )
    .max(8)
    .default([]),
  contentGapOpportunities: z
    .array(
      z.object({
        topic: z.string().trim().min(3).max(200),
        targetCollection: z.string().trim().min(1).max(64).default("auto"),
        searchIntent: z
          .enum(["informational", "commercial", "transactional", "navigational"])
          .default("informational"),
        whyItWins: z.string().trim().min(5).max(450),
        readyDirectorCommand: z.string().trim().min(8).max(600),
      }),
    )
    .min(1)
    .max(8),
  technicalAndStructureFixes: z
    .array(
      z.object({
        area: z
          .enum(["on_page", "internal_link", "schema", "technical", "ux"])
          .default("on_page"),
        priority: z.enum(["high", "medium", "low"]).default("high"),
        issue: z.string().trim().min(3).max(400),
        solution: z.string().trim().min(5).max(600),
        expectedImpact: z.string().trim().min(3).max(320),
      }),
    )
    .min(1)
    .max(10),
  roadmap30Days: z
    .array(
      z.object({
        week: z.string().trim().min(2).max(50),
        focus: z.string().trim().min(3).max(220),
        deliverables: z.array(z.string().trim().min(2).max(280)).min(1).max(6),
      }),
    )
    .max(5)
    .default([]),
});

export type SeoAuditPlanPayload = z.infer<typeof seoAuditPlanSchema>;

export interface LiveHtmlSeoSignals {
  url: string;
  title: string;
  titleLength: number;
  metaDescription: string;
  metaDescriptionLength: number;
  h1Count: number;
  firstH1: string;
  h2Count: number;
  hasCanonical: boolean;
  hasOgImage: boolean;
  jsonLdTypes: string[];
  imgTotal: number;
  imgMissingAlt: number;
}

export interface RobotsTxtSignals {
  reachable: boolean;
  hasSitemapDirective: boolean;
  blocksAll: boolean;
  disallowCount: number;
}

export interface WebsiteSeoAuditPlanResult {
  generatedAt: string;
  brandName: string;
  websiteUrl: string;
  sources: {
    analysisMode: "ai_live_search" | "ai_standard" | "fallback_deterministic";
    providerUsed: string | null;
    modelUsed: string | null;
    attemptedModels: string[];
    agentUsed: {
      id: string;
      slug: string;
      name: string;
      executionId: string | null;
    } | null;
    gscStatus: "gsc_live" | "workspace_seo_db" | "empty";
    gscQueriesCount: number;
    quickWinsCount: number;
    topPagesCount: number;
    gscSummary: GscKpiSummary | null;
    topQueriesSnapshot: GscQueryRow[];
    topPagesSnapshot: GscPageRow[];
    sitemapCount: number;
    webTrendsCount: number;
    cmsCollections: string[];
    usedGoogleSearch: boolean;
    htmlAudit: LiveHtmlSeoSignals | null;
    innerPageAudits: LiveHtmlSeoSignals[];
    robotsTxt: RobotsTxtSignals | null;
  };
  plan: SeoAuditPlanPayload;
}

export interface SeoAuditModelAttempt {
  providerName: AIProviderName;
  apiKey: string;
  baseUrl: string | null;
  modelName: string;
  useGoogleSearch: boolean;
}

const GEMINI_FAILOVER_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
  "gemini-2.5-flash-lite",
] as const;

function supportsGeminiLiveSearch(modelName: string): boolean {
  return !modelName.toLowerCase().includes("lite");
}

/**
 * Pure helper that constructs an ordered Multi-Key -> Multi-Model -> Multi-Provider
 * failover chain so SEO Audit never stalls when one Gemini model hits daily quota.
 */
export function buildSeoAuditModelAttempts(params: {
  preferredProvider?: string;
  preferredModel?: string;
  seoSpecialistConfig?: { provider: string; model: string } | null;
  activeProviders: Array<{
    provider: string;
    apiKey: string;
    baseUrl: string | null;
    defaultModel: string;
  }>;
  maxAttempts?: number;
}): SeoAuditModelAttempt[] {
  const maxAttempts = params.maxAttempts ?? 8;
  const attempts: SeoAuditModelAttempt[] = [];
  const seen = new Set<string>();

  const pushAttempt = (attempt: SeoAuditModelAttempt) => {
    if (attempts.length >= maxAttempts) return;
    const dedupeKey = `${attempt.providerName}|${attempt.apiKey.slice(-6)}|${attempt.modelName}|${attempt.useGoogleSearch ? "1" : "0"}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    attempts.push(attempt);
  };

  const validProviders = params.activeProviders.filter((p) =>
    Boolean(p.apiKey?.trim()),
  );
  if (validProviders.length === 0) return [];

  const geminiRows = validProviders.filter((p) => p.provider === "gemini");
  const otherRows = validProviders.filter((p) => p.provider !== "gemini");

  // 1. Primary choice: explicit user selection -> AI SEO Specialist config
  const primaryProvider =
    params.preferredProvider?.trim() ||
    params.seoSpecialistConfig?.provider?.trim() ||
    "";
  const primaryModel =
    params.preferredModel?.trim() ||
    params.seoSpecialistConfig?.model?.trim() ||
    "";

  if (primaryProvider && primaryModel) {
    const matchingRows = validProviders.filter(
      (p) => p.provider === primaryProvider,
    );
    for (const row of matchingRows) {
      pushAttempt({
        providerName: row.provider as AIProviderName,
        apiKey: row.apiKey,
        baseUrl: row.baseUrl,
        modelName: primaryModel,
        useGoogleSearch:
          row.provider === "gemini" && supportsGeminiLiveSearch(primaryModel),
      });
    }
  }

  // 2. Multi-model Gemini failover across all active Gemini keys
  if (geminiRows.length > 0) {
    const candidateModels = Array.from(
      new Set([
        ...GEMINI_FAILOVER_MODELS,
        ...geminiRows.map((r) => r.defaultModel).filter(Boolean),
      ]),
    );
    for (const modelName of candidateModels) {
      for (const row of geminiRows) {
        pushAttempt({
          providerName: "gemini",
          apiKey: row.apiKey,
          baseUrl: row.baseUrl,
          modelName,
          useGoogleSearch: supportsGeminiLiveSearch(modelName),
        });
      }
    }
  }

  // 3. Multi-provider failover (OpenAI, OpenRouter, Anthropic, DeepSeek, Groq...)
  for (const row of otherRows) {
    if (!row.defaultModel) continue;
    pushAttempt({
      providerName: row.provider as AIProviderName,
      apiKey: row.apiKey,
      baseUrl: row.baseUrl,
      modelName: row.defaultModel,
      useGoogleSearch: false,
    });
  }

  return attempts;
}

export function parseRobotsTxtSignals(text: string): RobotsTxtSignals {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
  let hasSitemapDirective = false;
  let disallowCount = 0;
  let inStarAgent = false;
  let blocksAll = false;

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.startsWith("sitemap:")) {
      hasSitemapDirective = true;
    } else if (lower.startsWith("user-agent:")) {
      const agent = line.slice("user-agent:".length).trim();
      inStarAgent = agent === "*";
    } else if (lower.startsWith("disallow:")) {
      const pathVal = line.slice("disallow:".length).trim();
      if (pathVal.length > 0) {
        disallowCount += 1;
        if (inStarAgent && pathVal === "/") {
          blocksAll = true;
        }
      }
    }
  }

  return {
    reachable: true,
    hasSitemapDirective,
    blocksAll,
    disallowCount,
  };
}

async function inspectRobotsTxt(
  websiteUrl: string,
): Promise<RobotsTxtSignals | null> {
  if (!websiteUrl || process.env.NODE_ENV === "test") return null;
  try {
    const origin = new URL(websiteUrl).origin;
    const res = await safeHttpsRequest(`${origin}/robots.txt`, {
      method: "GET",
      headers: {
        Accept: "text/plain,*/*",
      },
      timeoutMs: 6_000,
      maxResponseBytes: 30_000,
    });
    if (!res.ok || !res.text) {
      return {
        reachable: false,
        hasSitemapDirective: false,
        blocksAll: false,
        disallowCount: 0,
      };
    }
    return parseRobotsTxtSignals(res.text.slice(0, 20_000));
  } catch {
    return null;
  }
}

function stripTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Pure HTML technical SEO inspector (runs on live fetched HTML & unit tests).
 */
export function extractHtmlSeoSignals(
  html: string,
  url: string,
): LiveHtmlSeoSignals {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = stripTags(titleMatch?.[1] ?? "");

  const metaDescMatch =
    /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(
      html,
    ) ??
    /<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i.exec(
      html,
    );
  const metaDescription = (metaDescMatch?.[1] ?? "").trim();

  const h1Matches = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  const h2Matches = [...html.matchAll(/<h2\b[^>]*>/gi)];
  const hasCanonical = /<link[^>]+rel=["']canonical["'][^>]*>/i.test(html);
  const hasOgImage = /<meta[^>]+property=["']og:image["'][^>]*>/i.test(html);

  const jsonLdTypes = new Set<string>();
  const ldMatches = [
    ...html.matchAll(
      /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  for (const m of ldMatches) {
    const rawJson = m[1] ?? "";
    const typeMatches = [...rawJson.matchAll(/"@type"\s*:\s*"([^"]+)"/g)];
    for (const tm of typeMatches) {
      if (tm[1]) jsonLdTypes.add(tm[1]);
    }
  }

  const imgTags = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  let imgMissingAlt = 0;
  for (const tag of imgTags) {
    const altMatch = /\balt\s*=\s*["']([^"']*)["']/i.exec(tag);
    if (!altMatch || !altMatch[1]?.trim()) {
      imgMissingAlt += 1;
    }
  }

  return {
    url,
    title,
    titleLength: title.length,
    metaDescription,
    metaDescriptionLength: metaDescription.length,
    h1Count: h1Matches.length,
    firstH1: stripTags(h1Matches[0]?.[1] ?? "").slice(0, 140),
    h2Count: h2Matches.length,
    hasCanonical,
    hasOgImage,
    jsonLdTypes: Array.from(jsonLdTypes).slice(0, 10),
    imgTotal: imgTags.length,
    imgMissingAlt,
  };
}

async function inspectLiveHomepageSeo(
  websiteUrl: string,
): Promise<LiveHtmlSeoSignals | null> {
  if (!websiteUrl || process.env.NODE_ENV === "test") return null;
  try {
    const res = await safeHttpsRequest(websiteUrl, {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml" },
      timeoutMs: 10_000,
      maxResponseBytes: 350_000,
    });
    if (!res.ok || !res.text) return null;
    return extractHtmlSeoSignals(res.text, websiteUrl);
  } catch {
    return null;
  }
}

function toSafeStr(val: unknown, maxLen: number, fallback = ""): string {
  if (typeof val === "string") {
    const t = val.trim();
    return t ? t.slice(0, maxLen) : fallback;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    return String(val).slice(0, maxLen);
  }
  return fallback;
}

function toSafeInt(val: unknown, fallback = 0): number {
  if (typeof val === "number" && Number.isFinite(val)) return Math.max(0, Math.round(val));
  if (typeof val === "string") {
    const n = Number.parseInt(val.replace(/[^\d-]/g, ""), 10);
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return fallback;
}

function normalizeArea(
  val: unknown,
): "on_page" | "internal_link" | "schema" | "technical" | "ux" {
  const s = String(val ?? "").toLowerCase().trim();
  if (s === "on_page" || s === "internal_link" || s === "schema" || s === "technical" || s === "ux") {
    return s;
  }
  if (s.includes("link")) return "internal_link";
  if (s.includes("schema") || s.includes("structured")) return "schema";
  if (s.includes("ux") || s.includes("mobile") || s.includes("speed")) return "ux";
  if (s.includes("tech") || s.includes("crawl") || s.includes("index")) return "technical";
  return "on_page";
}

function normalizeIntent(
  val: unknown,
): "informational" | "commercial" | "transactional" | "navigational" {
  const s = String(val ?? "").toLowerCase().trim();
  if (s === "commercial" || s === "transactional" || s === "navigational") {
    return s;
  }
  return "informational";
}

function normalizePriority(val: unknown): "high" | "medium" | "low" {
  const s = String(val ?? "").toLowerCase().trim();
  if (s === "medium" || s === "low") return s;
  return "high";
}

/**
 * Bulletproof parser for AI SEO Audit Plan JSON:
 * Normalizes types (numeric positions, string impressions, enum aliases, long strings)
 * before Zod validation so real AI output is never silently dropped to fallback.
 */
export function parseSeoAuditPlanJson(
  rawText: string,
): SeoAuditPlanPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const raw = JSON.parse(candidate.slice(start, end + 1)) as Record<
      string,
      unknown
    >;

    const rawScore = toSafeInt(raw.seoHealthScore, 70);
    const normalized = {
      executiveSummary: toSafeStr(raw.executiveSummary, 1450),
      seoHealthScore: Math.min(100, Math.max(1, rawScore)),
      quickWinOptimizations: Array.isArray(raw.quickWinOptimizations)
        ? raw.quickWinOptimizations
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
            .slice(0, 8)
            .map((x) => {
              const posRaw = x.currentPosition;
              const currentPosition =
                typeof posRaw === "number"
                  ? `Vị trí ${posRaw.toFixed(1)}`
                  : toSafeStr(posRaw, 48, "Top 4-15");
              return {
                query: toSafeStr(x.query, 175),
                currentPosition,
                impressions: toSafeInt(x.impressions, 0),
                issue: toSafeStr(x.issue, 390, "Cần tối ưu Title/Meta để tăng CTR."),
                concreteFix: toSafeStr(
                  x.concreteFix,
                  580,
                  "Cập nhật Meta Title chứa từ khóa chính ở đầu và bổ sung liên kết nội bộ.",
                ),
                suggestedTitleOrMeta: toSafeStr(x.suggestedTitleOrMeta, 290, ""),
              };
            })
            .filter((x) => x.query.length > 0)
        : [],
      contentGapOpportunities: Array.isArray(raw.contentGapOpportunities)
        ? raw.contentGapOpportunities
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
            .slice(0, 8)
            .map((x) => ({
              topic: toSafeStr(x.topic, 195),
              targetCollection: toSafeStr(x.targetCollection, 60, "auto"),
              searchIntent: normalizeIntent(x.searchIntent),
              whyItWins: toSafeStr(
                x.whyItWins,
                440,
                "Nhu cầu tìm kiếm cao, ít đối thủ tối ưu kỹ.",
              ),
              readyDirectorCommand: toSafeStr(
                x.readyDirectorCommand,
                580,
                `Tạo nội dung chuẩn SEO cho chủ đề ${toSafeStr(x.topic, 120)}`,
              ),
            }))
            .filter((x) => x.topic.length >= 3)
        : [],
      technicalAndStructureFixes: Array.isArray(raw.technicalAndStructureFixes)
        ? raw.technicalAndStructureFixes
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
            .slice(0, 10)
            .map((x) => ({
              area: normalizeArea(x.area),
              priority: normalizePriority(x.priority),
              issue: toSafeStr(x.issue, 390),
              solution: toSafeStr(x.solution, 580),
              expectedImpact: toSafeStr(
                x.expectedImpact,
                310,
                "Cải thiện tốc độ index và thứ hạng tìm kiếm tự nhiên.",
              ),
            }))
            .filter((x) => x.issue.length >= 3 && x.solution.length >= 5)
        : [],
      roadmap30Days: Array.isArray(raw.roadmap30Days)
        ? raw.roadmap30Days
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
            .slice(0, 5)
            .map((x, idx) => ({
              week: toSafeStr(x.week, 48, `Tuần ${idx + 1}`),
              focus: toSafeStr(x.focus, 210, "Tối ưu SEO ưu tiên"),
              deliverables: Array.isArray(x.deliverables)
                ? x.deliverables
                    .map((d) => toSafeStr(d, 270))
                    .filter((d) => d.length >= 2)
                    .slice(0, 6)
                : ["Rà soát và triển khai tối ưu theo kế hoạch tuần."],
            }))
            .filter((x) => x.deliverables.length > 0)
        : [],
    };

    const validated = seoAuditPlanSchema.safeParse(normalized);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

export function buildFallbackSeoAuditPlan(params: {
  brandName: string;
  industry: string;
  websiteUrl: string;
  collectionNames: string[];
  quickWins: Array<{
    query: string;
    position: number;
    impressions: number;
    ctr?: number;
  }>;
  topQueries: Array<{ query: string; clicks: number; impressions: number }>;
  webTitles: string[];
  htmlAudit?: LiveHtmlSeoSignals | null;
}): SeoAuditPlanPayload {
  const defaultCol = params.collectionNames.includes("blog_posts")
    ? "blog_posts"
    : params.collectionNames[0] || "auto";

  const techFixes: SeoAuditPlanPayload["technicalAndStructureFixes"] = [];
  if (params.htmlAudit) {
    if (
      params.htmlAudit.titleLength === 0 ||
      params.htmlAudit.titleLength > 65 ||
      params.htmlAudit.metaDescriptionLength < 80
    ) {
      techFixes.push({
        area: "on_page",
        priority: "high",
        issue: `Trang chủ hiện có Title dài ${params.htmlAudit.titleLength} ký tự và Meta Description dài ${params.htmlAudit.metaDescriptionLength} ký tự.`,
        solution:
          "Chuẩn hóa Title trang chủ trong khoảng 50–62 ký tự (chứa từ khóa chính) và Meta Description 130–155 ký tự.",
        expectedImpact: "Tăng CTR hiển thị trên Google Search 15–30%.",
      });
    }
    if (!params.htmlAudit.hasCanonical || params.htmlAudit.jsonLdTypes.length === 0) {
      techFixes.push({
        area: "schema",
        priority: "high",
        issue: `${!params.htmlAudit.hasCanonical ? "Thiếu thẻ <link rel=\"canonical\">. " : ""}${params.htmlAudit.jsonLdTypes.length === 0 ? "Chưa phát hiện Schema JSON-LD trên trang chủ." : ""}`.trim(),
        solution:
          "Bổ sung thẻ canonical chuẩn HTTPS và gắn Schema JSON-LD phù hợp đúng ngành (WebSite/Organization/ItemList/Article/VideoObject).",
        expectedImpact: "Tránh trùng lặp URL index và hỗ trợ hiển thị Rich Snippets.",
      });
    }
    if (params.htmlAudit.imgMissingAlt > 0) {
      techFixes.push({
        area: "technical",
        priority: "medium",
        issue: `Phát hiện ${params.htmlAudit.imgMissingAlt}/${params.htmlAudit.imgTotal} thẻ <img> trên trang chủ đang thiếu thuộc tính alt.`,
        solution:
          "Bổ sung thuộc tính alt mô tả tự nhiên chứa từ khóa ngữ cảnh cho toàn bộ ảnh hiển thị.",
        expectedImpact: "Tăng traffic từ Google Images và điểm Accessibility/SEO.",
      });
    }
  }
  if (techFixes.length === 0) {
    techFixes.push(
      {
        area: "on_page",
        priority: "high",
        issue: "Tiêu đề & Meta Description của các trang Top 4–15 chưa tối ưu CTR.",
        solution:
          "Chuẩn hóa Meta Title 50–62 ký tự (đặt từ khóa chính ở đầu) và Meta Description 130–155 ký tự.",
        expectedImpact: "Tăng CTR tự nhiên thêm 20–40% cho nhóm từ khóa đã có hiển thị.",
      },
      {
        area: "internal_link",
        priority: "high",
        issue: "Chưa liên kết chéo đồng bộ giữa các bảng/chuyên mục trên website.",
        solution:
          "Xây dựng liên kết nội bộ 2 chiều giữa trang danh mục chính và các trang chi tiết cùng chủ đề.",
        expectedImpact: "Tăng tốc độ Googlebot index trang mới và phân bổ sức mạnh SEO toàn site.",
      },
      {
        area: "schema",
        priority: "medium",
        issue: "Cần tối ưu Schema Markup và tốc độ ảnh WebP trên Mobile.",
        solution:
          "Triển khai Schema JSON-LD đúng ngành và nén toàn bộ ảnh sang WebP giữ nguyên tỷ lệ.",
        expectedImpact: "Cải thiện Core Web Vitals và độ nổi bật trên SERP.",
      },
    );
  }

  return {
    executiveSummary: `Phân tích dữ liệu GSC 28 ngày${params.htmlAudit ? " + quét HTML trực tiếp" : ""} và tín hiệu Internet cho ${params.brandName} (${params.industry}): phát hiện ${params.quickWins.length} từ khóa Quick-Win (Top 4–15) cần tối ưu CTR/On-page và cơ hội mở rộng nội dung theo cấu trúc bảng [${params.collectionNames.join(", ") || "website"}].`,
    seoHealthScore: params.quickWins.length > 0 ? 72 : 65,
    quickWinOptimizations: params.quickWins.slice(0, 5).map((qw) => ({
      query: qw.query,
      currentPosition: `Vị trí ${qw.position.toFixed(1)}`,
      impressions: qw.impressions,
      issue: `Đang có ${qw.impressions} lượt hiển thị nhưng đứng ngoài Top 3 nên mất phần lớn lượt nhấp tự nhiên.`,
      concreteFix: `Tối ưu lại Meta Title chứa chính xác từ khóa "${qw.query}" ở đầu tiêu đề, bổ sung đoạn mô tả giải đáp trực diện ý định tìm kiếm và chèn thêm 3–4 Internal Link từ các trang có traffic cao trỏ về trang đích.`,
      suggestedTitleOrMeta: `${qw.query} — Thông tin chi tiết & cập nhật mới nhất | ${params.brandName}`,
    })),
    contentGapOpportunities: [
      ...(params.topQueries.slice(0, 2).map((tq) => ({
        topic: `Mở rộng cụm nội dung vệ tinh xoay quanh "${tq.query}"`,
        targetCollection: defaultCol,
        searchIntent: "informational" as const,
        whyItWins: `Từ khóa trụ cột đang mang về ${tq.clicks} lượt click và ${tq.impressions} hiển thị — phủ thêm nội dung liên quan giúp Google đánh giá cao Topical Authority.`,
        readyDirectorCommand: `Mở rộng 5 ý tưởng nội dung mới cho bảng ${defaultCol} xoay quanh chủ đề "${tq.query}" dựa trên GSC 28 ngày và tránh trùng các trang đã có.`,
      })) as SeoAuditPlanPayload["contentGapOpportunities"]),
      {
        topic:
          params.webTitles[0] ||
          `Xu hướng tìm kiếm mới nhất ngành ${params.industry}`,
        targetCollection: defaultCol,
        searchIntent: "informational",
        whyItWins:
          "Đón đầu nhu cầu tìm kiếm mới trên Internet khi độ cạnh tranh từ khóa còn thấp.",
        readyDirectorCommand: `Nghiên cứu xu hướng mới nhất trên Internet thuộc ngành ${params.industry} và đề xuất 5 nội dung mới cho bảng ${defaultCol} của ${params.brandName}.`,
      },
    ],
    technicalAndStructureFixes: techFixes,
    roadmap30Days: [
      {
        week: "Tuần 1",
        focus: "Tối ưu Quick-Win GSC (Top 4–15)",
        deliverables: [
          "Rà soát và viết lại Meta Title/Description cho 5 trang có lượt hiển thị cao nhất trên GSC",
          "Bổ sung Internal Link từ trang chủ & trang top traffic về các trang Quick-Win",
        ],
      },
      {
        week: "Tuần 2",
        focus: "Lấp lỗ hổng nội dung (Content Gaps)",
        deliverables: [
          `Sản xuất 5–10 bản ghi/bài viết mới trên bảng ${defaultCol} nhắm từ khóa dài ít cạnh tranh`,
          "Tối ưu ảnh WebP chuẩn tỷ lệ và thẻ alt cho toàn bộ nội dung mới",
        ],
      },
      {
        week: "Tuần 3",
        focus: "Kỹ thuật SEO & Cấu trúc Topic Cluster",
        deliverables: [
          "Kiểm tra Sitemap XML, loại bỏ link 404/lỗi chuyển hướng",
          "Bổ sung Schema Markup chuẩn ngành và tối ưu tốc độ tải trên Mobile",
        ],
      },
      {
        week: "Tuần 4",
        focus: "Đo lường GSC & Nhân rộng nhóm từ khóa thắng",
        deliverables: [
          "So sánh thứ hạng & CTR 28 ngày trước/sau trên Google Search Console",
          "Mở rộng thêm cụm nội dung cho 3 chủ đề tăng trưởng mạnh nhất",
        ],
      },
    ],
  };
}

export async function generateWebsiteSeoOptimizationPlan(params: {
  workspaceId: string;
  focusGoal?: string;
  preferredProvider?: string;
  preferredModel?: string;
  triggeredByType?: "user" | "service" | "system";
  triggeredById?: string;
  correlationId?: string | null;
}): Promise<WebsiteSeoAuditPlanResult> {
  const startedAt = new Date();
  const dataFetchStart = Date.now();
  const knowledgeRepo = new KnowledgeRepository();
  const profile = await knowledgeRepo.getBusinessProfile(params.workspaceId);
  const brandName = profile.brand?.name?.trim() || "Doanh nghiệp";
  const industry = profile.brand?.industry?.trim() || "Đa ngành";
  const websiteUrl = profile.brand?.websiteUrl?.trim() || "";
  const description = profile.brand?.description?.trim().slice(0, 600) || "";

  const [gscRes, sitemapRes, webRes, cmsRes, htmlRes, robotsRes] =
    await Promise.allSettled([
      readWorkspaceGscInsights({
        workspaceId: params.workspaceId,
        days: 28,
        limit: 25,
      }),
      websiteUrl
        ? discoverWebsiteSitemapUrls(websiteUrl, 40)
        : Promise.resolve(null),
      fetchWebKnowledgeDigest({
        query: `${industry} ${brandName} ${params.focusGoal || "xu hướng SEO"}`.trim(),
        maxItems: 6,
      }),
      inspectWorkspaceWebsiteCmsSchema(params.workspaceId),
      inspectLiveHomepageSeo(websiteUrl),
      inspectRobotsTxt(websiteUrl),
    ]);

  const gsc = gscRes.status === "fulfilled" ? gscRes.value : null;
  const sitemap = sitemapRes.status === "fulfilled" ? sitemapRes.value : null;
  const webItems = webRes.status === "fulfilled" ? webRes.value.items : [];
  const cms = cmsRes.status === "fulfilled" ? cmsRes.value : null;
  const htmlAudit = htmlRes.status === "fulfilled" ? htmlRes.value : null;
  const robotsTxt = robotsRes.status === "fulfilled" ? robotsRes.value : null;

  const topQueries = gsc?.topQueries ?? [];
  const topPages = gsc?.topPages ?? [];
  const quickWins = gsc?.quickWins ?? [];
  const gscSummary = gsc?.summary ?? null;
  const collectionNames = cms?.collectionNames ?? [];

  // Inspect up to 2 real inner pages from GSC topPages (same root hostname ignoring www., excluding homepage)
  let innerPageAudits: LiveHtmlSeoSignals[] = [];
  if (websiteUrl && topPages.length > 0 && process.env.NODE_ENV !== "test") {
    try {
      const normalizeHost = (h: string) => h.toLowerCase().replace(/^www\./, "");
      const baseHost = normalizeHost(new URL(websiteUrl).hostname);
      const innerUrls = topPages
        .map((p) => p.page)
        .filter((u) => {
          try {
            const parsedUrl = new URL(u);
            return (
              normalizeHost(parsedUrl.hostname) === baseHost &&
              parsedUrl.pathname !== "/" &&
              parsedUrl.pathname.length > 1
            );
          } catch {
            return false;
          }
        })
        .slice(0, 2);

      if (innerUrls.length > 0) {
        const innerSettled = await Promise.allSettled(
          innerUrls.map((u) => inspectLiveHomepageSeo(u)),
        );
        innerPageAudits = innerSettled
          .filter(
            (r): r is PromiseFulfilledResult<LiveHtmlSeoSignals | null> =>
              r.status === "fulfilled" && r.value !== null,
          )
          .map((r) => r.value as LiveHtmlSeoSignals);
      }
    } catch {
      innerPageAudits = [];
    }
  }

  const gscStatus: "gsc_live" | "workspace_seo_db" | "empty" =
    gsc?.source === "gsc_live" && (topQueries.length > 0 || quickWins.length > 0)
      ? "gsc_live"
      : gsc?.source === "workspace_seo_db" && topQueries.length > 0
        ? "workspace_seo_db"
        : "empty";

  const fallbackPlan = buildFallbackSeoAuditPlan({
    brandName,
    industry,
    websiteUrl,
    collectionNames,
    quickWins,
    topQueries,
    webTitles: webItems.map((w) => w.title),
    htmlAudit,
  });

  const baseSources = {
    analysisMode: "fallback_deterministic" as const,
    providerUsed: null as string | null,
    modelUsed: null as string | null,
    attemptedModels: [] as string[],
    agentUsed: null as {
      id: string;
      slug: string;
      name: string;
      executionId: string | null;
    } | null,
    gscStatus,
    gscQueriesCount: topQueries.length,
    quickWinsCount: quickWins.length,
    topPagesCount: topPages.length,
    gscSummary,
    topQueriesSnapshot: topQueries.slice(0, 10),
    topPagesSnapshot: topPages.slice(0, 10),
    sitemapCount: sitemap?.discoveredUrls.length ?? 0,
    webTrendsCount: webItems.length,
    cmsCollections: collectionNames,
    usedGoogleSearch: false,
    htmlAudit,
    innerPageAudits,
    robotsTxt,
  };

  if (process.env.NODE_ENV === "test") {
    return {
      generatedAt: new Date().toISOString(),
      brandName,
      websiteUrl,
      sources: baseSources,
      plan: fallbackPlan,
    };
  }

  const dataFetchMs = Math.max(1, Date.now() - dataFetchStart);
  const attemptedModels: string[] = [];

  try {
    const agentRepo = new AgentRepository();
    const [seoSpecialist, activeProviderRows] = await Promise.all([
      agentRepo.findAgentBySlug(params.workspaceId, "seo-specialist"),
      agentRepo.listActiveProvidersWithSecrets(params.workspaceId),
    ]);

    const activePromptRecord = seoSpecialist
      ? await agentRepo
          .findPromptVersion(
            params.workspaceId,
            seoSpecialist.id,
            seoSpecialist.activePromptVersion,
          )
          .catch(() => null)
      : null;

    const agentPersonaGuidance = activePromptRecord?.systemPrompt
      ? `[HỒ SƠ & CHỈ DẪN RIÊNG CỦA NHÂN SỰ ${seoSpecialist?.name ?? "AI SEO Specialist"}]\n${activePromptRecord.systemPrompt.slice(0, 900)}`
      : "";

    const decryptedProviders: Array<{
      provider: string;
      apiKey: string;
      baseUrl: string | null;
      defaultModel: string;
    }> = [];

    for (const row of activeProviderRows) {
      if (row.status !== "active" || !row.encryptedApiKey) continue;
      try {
        const apiKey = decryptSecret(
          row.encryptedApiKey,
          getEnv().ENCRYPTION_MASTER_KEY,
        );
        if (apiKey) {
          decryptedProviders.push({
            provider: row.provider,
            apiKey,
            baseUrl: row.baseUrl,
            defaultModel: row.defaultModel,
          });
        }
      } catch {
        continue;
      }
    }

    const attempts = buildSeoAuditModelAttempts({
      preferredProvider: params.preferredProvider,
      preferredModel: params.preferredModel,
      seoSpecialistConfig: seoSpecialist
        ? {
            provider: seoSpecialist.modelProvider,
            model: seoSpecialist.modelName,
          }
        : null,
      activeProviders: decryptedProviders,
      maxAttempts: 8,
    });

    const gscContext = [
      gscSummary
        ? `Tổng quan GSC (${gscSummary.periodDays} ngày): ${gscSummary.totalClicks} clicks${gscSummary.clicksDeltaPct !== null ? ` (${gscSummary.clicksDeltaPct >= 0 ? "+" : ""}${gscSummary.clicksDeltaPct}% vs kỳ trước)` : ""}, ${gscSummary.totalImpressions} hiển thị${gscSummary.impressionsDeltaPct !== null ? ` (${gscSummary.impressionsDeltaPct >= 0 ? "+" : ""}${gscSummary.impressionsDeltaPct}%)` : ""}, CTR TB ${gscSummary.avgCtr}%, Vị trí TB ${gscSummary.avgPosition}.`
        : "",
      topQueries.length > 0
        ? `Top Queries GSC (28 ngày): ${topQueries.slice(0, 15).map((q) => `"${q.query}" (${q.clicks} click, ${q.impressions} imp, CTR ${q.ctr}%, pos ${q.position.toFixed(1)})`).join(" | ")}`
        : "",
      quickWins.length > 0
        ? `Quick-Win GSC (Top 4-15): ${quickWins.slice(0, 10).map((q) => `"${q.query}" (pos ${q.position.toFixed(1)}, ${q.impressions} imp, CTR ${q.ctr}%)`).join(" | ")}`
        : "",
      topPages.length > 0
        ? `Top Pages GSC (URL thật đang lên Google): ${topPages.slice(0, 10).map((p) => `${p.page} (${p.clicks} click, ${p.impressions} imp, CTR ${p.ctr}%, pos ${p.position.toFixed(1)})`).join(" | ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const liveHtmlContext = [
      htmlAudit
        ? [
            `[KẾT QUẢ QUÉT HTML THỰC TẾ TRANG CHỦ (${htmlAudit.url})]`,
            `- Title (${htmlAudit.titleLength} ký tự): "${htmlAudit.title}"`,
            `- Meta Description (${htmlAudit.metaDescriptionLength} ký tự): "${htmlAudit.metaDescription}"`,
            `- H1: ${htmlAudit.h1Count} thẻ (H1 đầu: "${htmlAudit.firstH1}") | H2: ${htmlAudit.h2Count} thẻ`,
            `- Canonical: ${htmlAudit.hasCanonical ? "CÓ" : "THIẾU"} | og:image: ${htmlAudit.hasOgImage ? "CÓ" : "THIẾU"}`,
            `- Schema JSON-LD phát hiện: ${htmlAudit.jsonLdTypes.length > 0 ? htmlAudit.jsonLdTypes.join(", ") : "KHÔNG CÓ"}`,
            `- Ảnh <img>: ${htmlAudit.imgTotal} ảnh, trong đó ${htmlAudit.imgMissingAlt} ảnh THIẾU alt`,
          ].join("\n")
        : "",
      robotsTxt
        ? `[KIỂM TRA ROBOTS.TXT]: ${robotsTxt.reachable ? `Có file robots.txt | Sitemap directive: ${robotsTxt.hasSitemapDirective ? "CÓ" : "THIẾU"} | Chặn toàn site (Disallow: /): ${robotsTxt.blocksAll ? "CÓ (NGUY HIỂM!)" : "KHÔNG"} | Số rule Disallow: ${robotsTxt.disallowCount}` : "Không tìm thấy /robots.txt (404/lỗi)"}`
        : "",
      ...innerPageAudits.map((page) =>
        [
          `[QUÉT HTML TRANG CON TOP GSC (${page.url})]`,
          `- Title (${page.titleLength}kt): "${page.title}" | Meta Desc: ${page.metaDescriptionLength}kt | H1: ${page.h1Count} | Canonical: ${page.hasCanonical ? "CÓ" : "THIẾU"} | Schema: ${page.jsonLdTypes.join(", ") || "KHÔNG CÓ"} | Ảnh thiếu alt: ${page.imgMissingAlt}/${page.imgTotal}`,
        ].join("\n"),
      ),
    ]
      .filter(Boolean)
      .join("\n");

    for (const attempt of attempts) {
      const label = `${attempt.providerName}/${attempt.modelName}`;
      if (!attemptedModels.includes(label)) {
        attemptedModels.push(label);
      }
      const provider = createAIModelProvider({
        provider: attempt.providerName,
        apiKey: attempt.apiKey,
        baseUrl: attempt.baseUrl,
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      const modelCallStart = Date.now();
      try {
        const aiRes = await provider.generate({
          modelName: attempt.modelName,
          enableGoogleSearch: attempt.useGoogleSearch,
          expectJson: !attempt.useGoogleSearch,
          temperature: 0.25,
          maxOutputTokens: 2800,
          signal: controller.signal,
          systemPrompt: [
            "Bạn là Chuyên gia Kiểm toán & Chiến lược SEO Cấp Cao (Head of Technical & Content SEO) đa ngành.",
            agentPersonaGuidance,
            "Nhiệm vụ: Phân tích sâu dữ liệu GSC 28 ngày thật (cả Top Queries lẫn Top Pages URL) + kết quả quét HTML thực tế của Website + Sitemap + Cấu trúc bảng Database + tra cứu xu hướng trên Google Search để đưa ra BẢN GIẢI PHÁP TỐI ƯU SEO THỰC CHIẾN, CỤ THỂ (dẫn chứng số liệu thật, tuyệt đối không nói chung chung).",
            "Các giải pháp phải phủ đủ 4 trụ cột: (1) Quick-Win tối ưu từ khóa & URL cũ đang ở Top 4-15 hoặc CTR thấp; (2) Lỗ hổng nội dung mới theo đúng các bảng của Website; (3) Kỹ thuật SEO, Schema Markup, Internal Linking & Mobile UX dựa trên kết quả quét HTML thật; (4) Lộ trình 4 tuần.",
            `Các bảng công khai thật của Website: [${collectionNames.join(", ") || "auto"}].`,
            'CHỈ trả về đúng 1 khối JSON hợp lệ theo cấu trúc: {"executiveSummary":"...","seoHealthScore":75,"quickWinOptimizations":[{"query":"...","currentPosition":"Vị trí 7.2","impressions":500,"issue":"...","concreteFix":"...","suggestedTitleOrMeta":"..."}],"contentGapOpportunities":[{"topic":"...","targetCollection":"...","searchIntent":"informational|commercial|transactional|navigational","whyItWins":"...","readyDirectorCommand":"..."}],"technicalAndStructureFixes":[{"area":"on_page|internal_link|schema|technical|ux","priority":"high|medium|low","issue":"...","solution":"...","expectedImpact":"..."}],"roadmap30Days":[{"week":"Tuần 1","focus":"...","deliverables":["..."]}]}',
          ]
            .filter(Boolean)
            .join("\n"),
          userPrompt: [
            `Thương hiệu: ${brandName} | Ngành: ${industry} | Website: ${websiteUrl || "Chưa rõ"}`,
            description ? `Mô tả: ${description}` : "",
            params.focusGoal?.trim()
              ? `Mục tiêu ưu tiên: "${params.focusGoal.trim()}"`
              : "",
            gscContext ||
              "Chưa có dữ liệu GSC 28 ngày — hãy phân tích dựa trên HTML thực tế, Sitemap và Google Search.",
            liveHtmlContext,
            sitemap?.discoveredUrls.length
              ? `Sitemap (${sitemap.discoveredUrls.length} URL): ${sitemap.discoveredUrls.slice(0, 15).join(", ")}`
              : "",
            webItems.length > 0
              ? `Tin tức/Xu hướng Web: ${webItems.map((w) => w.title).join(" | ")}`
              : "",
            cms?.schemaSummary ? cms.schemaSummary.slice(0, 1600) : "",
            "Hãy nghiên cứu Google Search đối chiếu thực tế ngành này và xuất JSON giải pháp tối ưu SEO chi tiết, khả thi ngay bằng tiếng Việt.",
          ]
            .filter(Boolean)
            .join("\n\n"),
        });

        const parsed = parseSeoAuditPlanJson(aiRes.rawText);
        if (parsed) {
          const modelCallMs = Math.max(1, Date.now() - modelCallStart);
          const completedAt = new Date();
          const totalDurationMs = Math.max(
            1,
            completedAt.getTime() - startedAt.getTime(),
          );
          let loggedExecutionId: string | null = null;

          if (seoSpecialist) {
            const promptTokens = aiRes.usage?.promptTokens ?? 0;
            const completionTokens = aiRes.usage?.completionTokens ?? 0;
            const totalTokens =
              aiRes.usage?.totalTokens ?? promptTokens + completionTokens;
            const estimatedCostUsd = Number(
              ((promptTokens * 0.15 + completionTokens * 0.6) / 1_000_000).toFixed(6),
            );
            const steps: ExecutionStepRecord[] = [
              {
                stepOrder: 1,
                stepType: "tool_call",
                toolName: "gsc_analytics_reader",
                status: "ok",
                summary: `Đọc GSC 28 ngày (${topQueries.length} từ khóa, ${topPages.length} trang đích, ${quickWins.length} Quick-Win) + HTML trang chủ${innerPageAudits.length > 0 ? ` & ${innerPageAudits.length} trang con` : ""} + robots.txt.`,
                durationMs: dataFetchMs,
              },
              {
                stepOrder: 2,
                stepType: "model_call",
                status: "ok",
                summary: `${attempt.providerName}/${attempt.modelName}${attempt.useGoogleSearch ? " + Google Search Live" : ""} phân tích xong (${totalTokens} tokens).`,
                durationMs: modelCallMs,
              },
              {
                stepOrder: 3,
                stepType: "validate_output",
                status: "ok",
                summary: `Hoàn tất Bộ giải pháp SEO 4 phần (Điểm SEO: ${parsed.seoHealthScore}/100, ${parsed.quickWinOptimizations.length} Quick-Win, ${parsed.contentGapOpportunities.length} lỗ hổng nội dung).`,
                durationMs: 1,
              },
            ];

            try {
              const savedExec = await agentRepo.saveExecutionWithSteps({
                workspaceId: params.workspaceId,
                agentId: seoSpecialist.id,
                promptVersion: seoSpecialist.activePromptVersion,
                triggeredByType: params.triggeredByType ?? "user",
                triggeredById: params.triggeredById ?? "seo-center",
                correlationId: params.correlationId ?? null,
                provider: attempt.providerName,
                modelName: attempt.modelName,
                status: "completed",
                inputPayload: {
                  task: "website_seo_audit_plan",
                  websiteUrl,
                  focusGoal: params.focusGoal ?? null,
                  preferredModel: params.preferredModel ?? "auto",
                },
                contextSummary: `GSC: ${topQueries.length} từ khóa · ${topPages.length} trang đích · Sitemap: ${sitemap?.discoveredUrls.length ?? 0} URL`,
                outputPayload: parsed as unknown as Record<string, unknown>,
                decisionSummary: parsed.executiveSummary.slice(0, 500),
                promptTokens,
                completionTokens,
                totalTokens,
                estimatedCostUsd,
                durationMs: totalDurationMs,
                errorCode: null,
                errorMessage: null,
                startedAt,
                completedAt,
                steps,
              });
              loggedExecutionId = savedExec.id;
            } catch {
              // Non-fatal: still return the SEO audit plan even if logging fails
            }
          }

          return {
            generatedAt: completedAt.toISOString(),
            brandName,
            websiteUrl,
            sources: {
              ...baseSources,
              analysisMode: attempt.useGoogleSearch
                ? "ai_live_search"
                : "ai_standard",
              providerUsed: attempt.providerName,
              modelUsed: attempt.modelName,
              attemptedModels,
              agentUsed: seoSpecialist
                ? {
                    id: seoSpecialist.id,
                    slug: seoSpecialist.slug,
                    name: seoSpecialist.name,
                    executionId: loggedExecutionId,
                  }
                : null,
              usedGoogleSearch: attempt.useGoogleSearch,
            },
            plan: parsed,
          };
        }
      } catch {
        // Try next key / model / provider in failover chain
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // Non-fatal fallback
  }

  return {
    generatedAt: new Date().toISOString(),
    brandName,
    websiteUrl,
    sources: {
      ...baseSources,
      attemptedModels,
    },
    plan: fallbackPlan,
  };
}
