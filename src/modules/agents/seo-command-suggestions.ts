import "server-only";
import { z } from "zod";
import { createAIModelProvider } from "@/core/ai/provider-registry";
import { decryptSecret } from "@/core/security/encryption";
import { getEnv } from "@/lib/env";
import { AgentRepository } from "@/modules/agents/repository";
import { readWorkspaceGscInsights } from "@/modules/integrations/gsc-reader";
import { inspectWorkspaceWebsiteCmsSchema } from "@/modules/integrations/website-cms-write";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import { discoverWebsiteSitemapUrls } from "@/modules/knowledge/sitemap-crawler";
import { fetchWebKnowledgeDigest } from "@/modules/knowledge/web-learning";
import { MarketingRepository } from "@/modules/marketing/repository";
import type { AIProviderName } from "@/core/ai/types";

export const seoSuggestionItemSchema = z.object({
  label: z.string().trim().min(4).max(140),
  command: z.string().trim().min(10).max(800),
  targetCollection: z.string().trim().min(1).max(64).default("auto"),
  impact: z.enum(["high", "medium"]).default("high"),
  reason: z.string().trim().min(5).max(400),
});

export const seoSuggestionsResponseSchema = z.object({
  summary: z.string().trim().min(5).max(600),
  suggestions: z.array(seoSuggestionItemSchema).min(1).max(6),
});

export type SeoCommandSuggestion = z.infer<typeof seoSuggestionItemSchema>;

export interface SeoSuggestionsResult {
  sources: {
    gscStatus: "gsc_live" | "workspace_seo_db" | "empty";
    gscQueriesCount: number;
    quickWinsCount: number;
    webTrendsCount: number;
    sitemapCount: number;
    usedGoogleSearch: boolean;
  };
  summary: string;
  suggestions: SeoCommandSuggestion[];
}

export function parseSeoSuggestionsJson(
  rawText: string,
): z.infer<typeof seoSuggestionsResponseSchema> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsedJson = JSON.parse(candidate.slice(start, end + 1)) as {
      summary?: unknown;
      suggestions?: unknown;
    };
    const normalized = {
      summary:
        typeof parsedJson.summary === "string"
          ? parsedJson.summary.trim().slice(0, 580)
          : "",
      suggestions: Array.isArray(parsedJson.suggestions)
        ? parsedJson.suggestions
            .filter(
              (s): s is Record<string, unknown> =>
                Boolean(s && typeof s === "object"),
            )
            .map((s) => ({
              label:
                typeof s.label === "string" ? s.label.trim().slice(0, 130) : "",
              command:
                typeof s.command === "string"
                  ? s.command.trim().slice(0, 780)
                  : "",
              targetCollection:
                typeof s.targetCollection === "string" &&
                s.targetCollection.trim()
                  ? s.targetCollection.trim().slice(0, 64)
                  : "auto",
              impact: s.impact === "medium" ? ("medium" as const) : ("high" as const),
              reason:
                typeof s.reason === "string"
                  ? s.reason.trim().slice(0, 380)
                  : "Dựa trên dữ liệu GSC & xu hướng tìm kiếm thực tế.",
            }))
        : [],
    };
    const validated = seoSuggestionsResponseSchema.safeParse(normalized);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

export function buildFallbackSeoSuggestions(params: {
  brandName: string;
  industry: string;
  targetCollection?: string;
  collectionNames: string[];
  quickWins: Array<{ query: string; position: number; impressions: number }>;
  topQueries: Array<{ query: string; clicks: number; impressions: number }>;
  webTitles: string[];
}): z.infer<typeof seoSuggestionsResponseSchema> {
  const defaultCol =
    params.targetCollection && params.targetCollection !== "auto"
      ? params.targetCollection
      : params.collectionNames.includes("blog_posts")
        ? "blog_posts"
        : params.collectionNames[0] || "auto";

  const suggestions: SeoCommandSuggestion[] = [];

  for (const qw of params.quickWins.slice(0, 2)) {
    suggestions.push({
      label: `Đẩy Top 1-3: "${qw.query.slice(0, 42)}"`,
      command: `Tạo nội dung chuẩn SEO chuyên sâu nhắm từ khóa Quick-Win "${qw.query}" (đang ở vị trí ${qw.position.toFixed(1)} với ${qw.impressions} lượt hiển thị trên GSC) để kéo lên Top 1-3 và tăng CTR.`,
      targetCollection: defaultCol,
      impact: "high",
      reason: `GSC 28 ngày: vị trí ${qw.position.toFixed(1)}, ${qw.impressions} lượt hiển thị — rất dễ bật lên Top 3.`,
    });
  }

  for (const tq of params.topQueries.slice(0, 2)) {
    if (suggestions.length >= 4) break;
    suggestions.push({
      label: `Mở rộng cụm chủ đề "${tq.query.slice(0, 38)}"`,
      command: `Mở rộng 5 ý tưởng nội dung vệ tinh xoay quanh từ khóa đang kéo nhiều traffic nhất trên GSC "${tq.query}" (${tq.impressions} lượt hiển thị) cho bảng ${defaultCol}, tránh trùng các trang hiện có trên Sitemap.`,
      targetCollection: defaultCol,
      impact: "high",
      reason: `Từ khóa trụ cột trên GSC (${tq.clicks} click / ${tq.impressions} hiển thị) — mở rộng Topic Cluster sẽ tăng sức mạnh toàn site.`,
    });
  }

  if (params.webTitles[0] && suggestions.length < 5) {
    suggestions.push({
      label: `Bắt xu hướng Internet: "${params.webTitles[0].slice(0, 36)}"`,
      command: `Bắt xu hướng tìm kiếm mới trên Internet liên quan đến "${params.webTitles[0]}" phù hợp với ${params.brandName} (${params.industry}) để tạo nội dung mới đón đầu lượt tìm kiếm.`,
      targetCollection: defaultCol,
      impact: "medium",
      reason: `Xu hướng mới đang lên trên Internet cùng ngành ${params.industry}.`,
    });
  }

  if (suggestions.length < 5) {
    suggestions.push({
      label: `Rà soát lỗ hổng nội dung cho bảng ${defaultCol}`,
      command: `Đối chiếu dữ liệu GSC 28 ngày qua với danh sách trang hiện có trên Sitemap và bảng ${defaultCol} của ${params.brandName}, đề xuất 5 nội dung mới có nhu cầu tìm kiếm cao nhất mà website còn thiếu.`,
      targetCollection: defaultCol,
      impact: "medium",
      reason: "Lấp khoảng trống nội dung so với nhu cầu tìm kiếm thực tế.",
    });
  }

  return {
    summary: `Đã tổng hợp ${params.quickWins.length} từ khóa Quick-Win từ GSC và ${params.webTitles.length} tín hiệu xu hướng Internet cho ${params.brandName}.`,
    suggestions: suggestions.slice(0, 5),
  };
}

export async function generateSeoCommandSuggestions(params: {
  workspaceId: string;
  targetCollection?: string;
}): Promise<SeoSuggestionsResult> {
  const knowledgeRepo = new KnowledgeRepository();
  const profile = await knowledgeRepo.getBusinessProfile(params.workspaceId);
  const brandName = profile.brand?.name?.trim() || "Doanh nghiệp";
  const industry = profile.brand?.industry?.trim() || "Đa ngành";
  const websiteUrl = profile.brand?.websiteUrl?.trim() || "";
  const focusCol =
    params.targetCollection && params.targetCollection !== "auto"
      ? params.targetCollection.trim().toLowerCase()
      : undefined;

  const [gscRes, sitemapRes, webRes, cmsRes, ideasRes] =
    await Promise.allSettled([
      readWorkspaceGscInsights({
        workspaceId: params.workspaceId,
        days: 28,
        limit: 20,
      }),
      websiteUrl
        ? discoverWebsiteSitemapUrls(websiteUrl, 30)
        : Promise.resolve(null),
      fetchWebKnowledgeDigest({
        query: `${industry} ${brandName} xu hướng tìm kiếm`,
        maxItems: 6,
      }),
      inspectWorkspaceWebsiteCmsSchema(params.workspaceId, focusCol),
      new MarketingRepository().listIdeas(params.workspaceId),
    ]);

  const gsc = gscRes.status === "fulfilled" ? gscRes.value : null;
  const sitemap = sitemapRes.status === "fulfilled" ? sitemapRes.value : null;
  const webItems = webRes.status === "fulfilled" ? webRes.value.items : [];
  const cms = cmsRes.status === "fulfilled" ? cmsRes.value : null;
  const existingIdeaTitles =
    ideasRes.status === "fulfilled"
      ? Array.from(
          new Set(
            ideasRes.value
              .filter((r) => r.status !== "rejected" && !r.isDuplicate)
              .map((r) => r.title.trim())
              .filter(Boolean),
          ),
        ).slice(0, 30)
      : [];

  const topQueries = gsc?.topQueries ?? [];
  const quickWins = gsc?.quickWins ?? [];
  const collectionNames = cms?.collectionNames ?? [];
  const gscStatus: "gsc_live" | "workspace_seo_db" | "empty" =
    gsc?.source === "gsc_live" && (topQueries.length > 0 || quickWins.length > 0)
      ? "gsc_live"
      : gsc?.source === "workspace_seo_db" && topQueries.length > 0
        ? "workspace_seo_db"
        : "empty";

  const fallback = buildFallbackSeoSuggestions({
    brandName,
    industry,
    targetCollection: focusCol,
    collectionNames,
    quickWins,
    topQueries,
    webTitles: webItems.map((i) => i.title),
  });

  if (process.env.NODE_ENV === "test") {
    return {
      sources: {
        gscStatus,
        gscQueriesCount: topQueries.length,
        quickWinsCount: quickWins.length,
        webTrendsCount: webItems.length,
        sitemapCount: sitemap?.discoveredUrls.length ?? 0,
        usedGoogleSearch: false,
      },
      ...fallback,
    };
  }

  // Try workspace active AI providers (Gemini Multi-Key Pool with Google Search Grounding first,
  // then any other active provider as provider-agnostic fallback).
  try {
    const agentRepo = new AgentRepository();
    const geminiPool = await agentRepo.findProvidersWithSecrets(
      params.workspaceId,
      "gemini",
    );

    const providerAttempts: Array<{
      providerName: AIProviderName;
      apiKey: string;
      baseUrl: string | null;
      modelName: string;
      useGoogleSearch: boolean;
    }> = [];

    for (const row of geminiPool) {
      if (row.status !== "active" || !row.encryptedApiKey) continue;
      try {
        const apiKey = decryptSecret(
          row.encryptedApiKey,
          getEnv().ENCRYPTION_MASTER_KEY,
        );
        if (apiKey) {
          providerAttempts.push({
            providerName: "gemini",
            apiKey,
            baseUrl: row.baseUrl,
            // Prefer fast high-quota Flash for SEO suggestion scans (preserves Pro quota)
            modelName: "gemini-2.5-flash",
            useGoogleSearch: true,
          });
        }
      } catch {
        continue;
      }
    }

    if (providerAttempts.length === 0) {
      const allProviders = await agentRepo.listProviders(params.workspaceId);
      const activeNonGemini = allProviders.find(
        (p) => p.status === "active" && p.hasApiKey && p.provider !== "gemini",
      );
      if (activeNonGemini) {
        const withSecret = await agentRepo.findProviderWithSecret(
          params.workspaceId,
          activeNonGemini.provider,
        );
        if (withSecret?.encryptedApiKey) {
          try {
            const apiKey = decryptSecret(
              withSecret.encryptedApiKey,
              getEnv().ENCRYPTION_MASTER_KEY,
            );
            if (apiKey) {
              providerAttempts.push({
                providerName: withSecret.provider as AIProviderName,
                apiKey,
                baseUrl: withSecret.baseUrl,
                modelName: withSecret.defaultModel,
                useGoogleSearch: false,
              });
            }
          } catch {
            // ignore
          }
        }
      }
    }

    const gscBlock =
      topQueries.length > 0 || quickWins.length > 0
        ? [
            `Top Queries GSC (28 ngày): ${topQueries.slice(0, 12).map((q) => `"${q.query}" (${q.clicks} click, ${q.impressions} imp, pos ${q.position.toFixed(1)})`).join(" | ")}`,
            quickWins.length > 0
              ? `Quick-Win GSC (Top 4-15, cần đẩy lên Top 1-3): ${quickWins.slice(0, 8).map((q) => `"${q.query}" (pos ${q.position.toFixed(1)}, ${q.impressions} imp)`).join(" | ")}`
              : "",
          ]
            .filter(Boolean)
            .join("\n")
        : "Chưa có dữ liệu GSC 28 ngày — hãy dựa vào Hồ sơ Thương hiệu, Sitemap và tra cứu Google Search.";

    const allowedColsText = focusCol
      ? focusCol
      : collectionNames.length > 0
        ? collectionNames.join(", ")
        : "auto";

    for (const attempt of providerAttempts) {
      const provider = createAIModelProvider({
        provider: attempt.providerName,
        apiKey: attempt.apiKey,
        baseUrl: attempt.baseUrl,
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 24_000);
      try {
        const aiRes = await provider.generate({
          modelName: attempt.modelName,
          enableGoogleSearch: attempt.useGoogleSearch,
          expectJson: !attempt.useGoogleSearch,
          temperature: 0.25,
          maxOutputTokens: 1800,
          signal: controller.signal,
          systemPrompt: [
            "Bạn là Giám đốc SEO (Head of SEO) đa ngành.",
            "Nhiệm vụ: Dựa vào số liệu GSC 28 ngày thật + Sitemap + cấu trúc bảng Database Website + xu hướng tìm kiếm mới nhất, đề xuất ĐÚNG 5 câu lệnh mẫu cụ thể, thực chiến để chủ doanh nghiệp bấm 1 phát là giao cho Giám đốc AI triển khai cải thiện SEO ngay.",
            focusCol
              ? `CHỦ DOANH NGHIỆP ĐÃ KHÓA BẢNG ĐÍCH "${focusCol}": Cả 5 gợi ý BẮT BUỘC xoay quanh bảng "${focusCol}" và đặt "targetCollection":"${focusCol}".`
              : `Các bảng Website hiện có: [${allowedColsText}]. Trường "targetCollection" PHẢI là 1 trong các bảng đó (hoặc "auto" nếu chưa kết nối DB).`,
            'CHỈ trả về đúng 1 khối JSON hợp lệ theo cấu trúc: {"summary":"<tóm tắt cơ hội SEO ngắn gọn 1-2 câu>","suggestions":[{"label":"<nhãn nút ngắn <= 65 ký tự>","command":"<câu lệnh đầy đủ, chi tiết cho Giám đốc AI>","targetCollection":"<tên bảng>","impact":"high"|"medium","reason":"<dẫn chứng từ GSC hoặc xu hướng Google>"}]}',
          ].join("\n"),
          userPrompt: [
            `Thương hiệu: ${brandName} | Ngành: ${industry} | Website: ${websiteUrl || "Chưa rõ"}`,
            gscBlock,
            existingIdeaTitles.length > 0
              ? `Ý tưởng ĐÃ CÓ trong Trung tâm Ý tưởng (KHÔNG gợi ý trùng): ${existingIdeaTitles.join(", ").slice(0, 900)}`
              : "",
            sitemap?.discoveredUrls.length
              ? `Một số URL hiện có trên Sitemap (${sitemap.discoveredUrls.length} URL): ${sitemap.discoveredUrls.slice(0, 12).join(", ")}`
              : "",
            webItems.length > 0
              ? `Tin tức / Xu hướng Web gần đây: ${webItems.map((w) => w.title).join(" | ")}`
              : "",
            cms?.schemaSummary ? cms.schemaSummary.slice(0, 1400) : "",
            "Hãy đề xuất 5 lệnh SEO chất lượng nhất, hoàn toàn mới (không bịa số liệu, không trùng trang/ý tưởng đã có).",
          ]
            .filter(Boolean)
            .join("\n\n"),
        });

        const parsed = parseSeoSuggestionsJson(aiRes.rawText);
        if (parsed && parsed.suggestions.length > 0) {
          const normalizedSuggestions = parsed.suggestions
            .slice(0, 5)
            .map((s) => ({
              ...s,
              targetCollection: focusCol || s.targetCollection,
            }));
          return {
            sources: {
              gscStatus,
              gscQueriesCount: topQueries.length,
              quickWinsCount: quickWins.length,
              webTrendsCount: webItems.length,
              sitemapCount: sitemap?.discoveredUrls.length ?? 0,
              usedGoogleSearch: attempt.useGoogleSearch,
            },
            summary: parsed.summary,
            suggestions: normalizedSuggestions,
          };
        }
      } catch {
        // Try next key in pool
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // Non-fatal: fall back cleanly to deterministic GSC/web suggestions
  }

  return {
    sources: {
      gscStatus,
      gscQueriesCount: topQueries.length,
      quickWinsCount: quickWins.length,
      webTrendsCount: webItems.length,
      sitemapCount: sitemap?.discoveredUrls.length ?? 0,
      usedGoogleSearch: false,
    },
    ...fallback,
  };
}
