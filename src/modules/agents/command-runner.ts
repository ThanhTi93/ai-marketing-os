import crypto from "crypto";
import { seoBriefOutputSchema } from "@/config/agent-schemas";
import { reportAgentHandoff } from "@/core/agent-engine/live-telemetry";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/core/errors/app-error";
import { hasPermission } from "@/core/security/permissions";
import { recordAuditLog } from "@/core/security/audit";
import { AgentRepository } from "@/modules/agents/repository";
import { AgentService } from "@/modules/agents/service";
import { normalizeVietnameseText } from "@/modules/knowledge/chunker";
import { KnowledgeService } from "@/modules/knowledge/service";
import { discoverWebsiteSitemapUrls } from "@/modules/knowledge/sitemap-crawler";
import {
  fetchWebKnowledgeDigest,
  sanitizeUntrustedWebText,
} from "@/modules/knowledge/web-learning";
import { readWorkspaceGscInsights } from "@/modules/integrations/gsc-reader";
import {
  factCheckCatalogCandidates,
  researchVerifiedCatalogEntities,
} from "@/modules/integrations/cms-fact-checker";
import {
  checkWebsiteCmsDuplicates,
  inspectWorkspaceWebsiteCmsSchema,
  isAllowedCmsCollection,
  type CmsCollectionMediaSchema,
} from "@/modules/integrations/website-cms-write";
import { MarketingRepository } from "@/modules/marketing/repository";
import { createMarketingService } from "@/modules/marketing/service";
import { renderVerticalMp4Video } from "@/modules/video-studio/renderer";

export type DirectorTargetChannel = "auto" | "facebook" | "tiktok" | "website";
export type DirectorExecutionMode = "ideas_only" | "auto_draft";

const WRITER_PRODUCTION_SLUGS = new Set([
  "content-writer",
  "copywriter",
  "facebook-manager",
  "website-manager",
  "video-creator",
  "tiktok-manager",
]);

const CHANNEL_FORMAT_RULES: Record<
  Exclude<DirectorTargetChannel, "auto">,
  {
    label: string;
    strictInstruction: string;
    specialists: Array<{ slug: string; task: (cmd: string) => string }>;
  }
> = {
  facebook: {
    label: "Bài đăng Facebook Fanpage",
    strictInstruction:
      "ĐỊNH DẠNG BẮT BUỘC: Bài viết đọc trên Facebook Fanpage (2 dòng đầu là Hook thu hút trước nút Xem thêm, đoạn văn ngắn 2-3 dòng thân thiện mobile, CTA nhắn tin/bình luận). TUYỆT ĐỐI KHÔNG viết theo kiểu phân cảnh video (Cảnh 1/Cảnh 2, góc quay, lời thoại MC).",
    specialists: [
      {
        slug: "idea-generator",
        task: (cmd) =>
          `Sinh 5 ý tưởng bài đăng chuyên biệt cho kênh FACEBOOK FANPAGE (dạng bài viết đọc + ảnh, TUYỆT ĐỐI KHÔNG phải kịch bản video; tất cả đặt channel="facebook") kèm Hook & CTA cho yêu cầu: "${cmd}"`,
      },
      {
        slug: "facebook-manager",
        task: (cmd) =>
          `Soạn hoàn chỉnh đúng 1 bài đăng Facebook Fanpage chuẩn mobile (Hook 2 dòng đầu trước nút Xem thêm, nội dung giá trị thực tế, CTA nhắn tin/bình luận; TUYỆT ĐỐI KHÔNG viết kiểu phân cảnh video) cho yêu cầu: "${cmd}"`,
      },
    ],
  },
  tiktok: {
    label: "Video ngắn TikTok / Reels 9:16",
    strictInstruction:
      "ĐỊNH DẠNG BẮT BUỘC: Kịch bản Video ngắn dọc 9:16 (Hook 3 giây đầu cực mạnh, chia 4–6 phân cảnh rõ góc quay visualShot, lời thoại tự nhiên nói ra miệng được, chữ nổi CapCut onScreenText, CTA chốt video).",
    specialists: [
      {
        slug: "idea-generator",
        task: (cmd) =>
          `Sinh 5 ý tưởng video ngắn 9:16 chuyên biệt cho kênh TIKTOK / REELS (30–45 giây, Hook 3s đầu mạnh; tất cả đặt channel="tiktok") cho yêu cầu: "${cmd}"`,
      },
      {
        slug: "video-creator",
        task: (cmd) =>
          `Viết kịch bản Video ngắn 9:16 hoàn chỉnh (Hook 3s đầu, storyboard 5 phân cảnh rõ góc quay, lời thoại tiếng Việt tự nhiên, chữ nổi CapCut, CTA) cho yêu cầu: "${cmd}"`,
      },
    ],
  },
  website: {
    label: "Website & SEO (Bài viết SEO + Quản lý dữ liệu công khai Website)",
    strictInstruction:
      "ĐỊNH DẠNG BẮT BUỘC CHO KÊNH WEBSITE: (1) Nếu là bài viết Blog/SEO: chuẩn SEO với H1/H2/H3 rõ ràng, giải đáp trọn vẹn Search Intent, đầy đủ metaTitle (50–65 ký tự), metaDescription (130–160 ký tự), focusKeyword, slug không dấu, gợi ý Internal Link thật từ Sitemap & CTA form đăng ký. (2) Nếu lệnh yêu cầu rà soát/cập nhật/thêm dữ liệu trên Website: chỉ rõ bảng công khai cần thao tác phù hợp với lĩnh vực doanh nghiệp (VD: blog_posts, products, services, categories, courses, offers, banners, reviews...), hành động (create/update) và nội dung chi tiết để Giám đốc duyệt qua Approval Gate; tuyệt đối không đụng bảng bảo mật (accounts, sessions, payments, leads, orders). TUYỆT ĐỐI KHÔNG viết kiểu phân cảnh video TikTok hay status ngắn Facebook.",
    specialists: [
      {
        slug: "seo-specialist",
        task: (cmd) =>
          `Phân tích dữ liệu Sitemap thật và Google Search Console (Quick-Win Top 4-20) đã nạp sẵn trong ngữ cảnh (chỉ gọi thêm tool website_sitemap_reader / gsc_analytics_reader nếu ngữ cảnh chưa có dữ liệu) để tránh trùng bài cũ, gom Internal Link thật và xác định nên viết bài mới (blog_posts) hay tối ưu/cập nhật dữ liệu cũ trên các bảng công khai Website cho yêu cầu: "${cmd}"`,
      },
      {
        slug: "trend-hunter",
        task: (cmd) =>
          `Kiểm tra các chủ đề và từ khóa đang được tìm kiếm nhiều (dùng web_news_search) liên quan đến ngành cho mục tiêu: "${cmd}"`,
      },
      {
        slug: "idea-generator",
        task: (cmd) =>
          `Dựa trên Kho Tri thức đã đồng bộ + dữ liệu Sitemap/GSC & từ khóa hot vừa nạp, sinh ĐÚNG 5 ý tưởng chuyên sâu chuẩn SEO cho kênh WEBSITE (tất cả đặt channel="website") cho yêu cầu: "${cmd}". BẮT BUỘC: (1) CẢ 5/5 ý tưởng PHẢI giữ nguyên cụm từ khóa chính & địa phương (nếu có trong yêu cầu) ngay trong "title" và gợi ý "slug" không dấu trong rationale; (2) Mỗi ý tưởng là 1 góc Search Intent khác nhau phù hợp đúng ngành hàng trong Hồ sơ Thương hiệu (VD: thông tin/hướng dẫn chuyên sâu, so sánh/đánh giá, danh sách nổi bật/xu hướng, kinh nghiệm thực tế, trang chuyển đổi theo mục tiêu website); (3) TUYỆT ĐỐI KHÔNG lặp lại cùng một tiêu đề hay lấy tên thương hiệu/trang chủ làm title chung.`,
      },
      {
        slug: "website-manager",
        task: (cmd) =>
          `Viết hoàn chỉnh bài Blog/Website SEO CHUYÊN SÂU (1.500–2.200 từ, tuyệt đối không viết bài mỏng 400–600 từ) cho yêu cầu: "${cmd}". BẮT BUỘC: (1) Đọc kỹ [Cấu trúc bảng Database Website thật] trong ngữ cảnh để điền đúng các trường mà Website đang dùng: title, hook (summary), body, cta, metaTitle (50–65 ký tự), metaDescription (130–160 ký tự), focusKeyword, slug không dấu, và BẮT BUỘC xuất 3–5 hashtags/tags ngắn gọn phù hợp với phong cách tags mẫu của Website; (2) Trong body BẮT BUỘC bắt đầu từ <h2> (KHÔNG chèn thẻ <h1> trùng lặp trong body), chia 4–6 mục H2/H3 sâu sắc, có ít nhất 1 BẢNG SO SÁNH (<table>) chi tiết, 1 mục FAQ (4–5 câu hỏi thường gặp), chèn Internal Link thật từ Sitemap và khung CTA kèm thông tin liên hệ chính xác từ Hồ sơ doanh nghiệp; (3) Nếu yêu cầu là thêm/sửa dữ liệu trên các bảng công khai Website (blog_posts, products, services, courses, offers, banners, reviews...), ghi rõ bảng mục tiêu, thao tác (POST/PATCH) và payload đề xuất đúng tên cột của bảng để duyệt qua Approval Gate; TUYỆT ĐỐI KHÔNG viết kiểu kịch bản phân cảnh video.`,
      },
    ],
  },
};

interface SpecialistKeywordRule {
  slug: string;
  keywords: RegExp;
  defaultTask: (cmd: string) => string;
}

const SPECIALIST_ROUTING_RULES: readonly SpecialistKeywordRule[] = [
  {
    slug: "video-creator",
    keywords: /tiktok|reels|video|clip|shorts|kịch bản video/i,
    defaultTask: (cmd) =>
      `Lên kịch bản video ngắn 9:16 (Hook 3s đầu, 5 phân cảnh, lời thoại, chữ nổi CapCut, CTA) phục vụ mục tiêu: "${cmd}"`,
  },
  {
    slug: "seo-specialist",
    keywords: /seo|website|google|từ khóa|blog|traffic|lưu lượng/i,
    defaultTask: (cmd) =>
      `Đề xuất bộ từ khóa SEO, dàn ý bài viết H1/H2/H3 và tối ưu Search Intent cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "facebook-manager",
    keywords: /facebook|fanpage|fb|bài đăng|post|social/i,
    defaultTask: (cmd) =>
      `Soạn bài đăng Facebook Fanpage thu hút (Hook 2 dòng đầu, nội dung giá trị, CTA inbox/bình luận) cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "lead-generation",
    keywords: /lead|khách hàng tiềm năng|thu hút khách|đăng ký|form|chuyển đổi/i,
    defaultTask: (cmd) =>
      `Thiết kế chiến thuật thu Lead chất lượng cao (Lead Magnet, ưu đãi mồi, CTA & phễu chuyển đổi) cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "market-researcher",
    keywords: /thị trường|đối thủ|nghiên cứu|chân dung khách hàng|khách hàng mục tiêu|phân khúc|insight/i,
    defaultTask: (cmd) =>
      `Nghiên cứu bối cảnh thị trường, nỗi đau khách hàng mục tiêu và điểm khác biệt cạnh tranh cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "idea-generator",
    keywords: /ý tưởng|concept|chiến dịch|campaign|kế hoạch nội dung|lịch đăng/i,
    defaultTask: (cmd) =>
      `Sinh 5 ý tưởng chiến dịch nội dung đa kênh kèm Hook và CTA chuyển đổi cao cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "copywriter",
    keywords: /quảng cáo|ads|bán hàng|chốt đơn|slogan|thông điệp|cta|ưu đãi/i,
    defaultTask: (cmd) =>
      `Viết bộ thông điệp quảng cáo & copy chuyển đổi cao (Hook, lợi ích cốt lõi, xử lý rào cản, CTA mạnh) cho: "${cmd}"`,
  },
  {
    slug: "growth-optimizer",
    keywords: /tăng trưởng|kpi|tối ưu|tỷ lệ chuyển đổi|view|lượt xem|thử nghiệm/i,
    defaultTask: (cmd) =>
      `Thiết kế 2–3 thử nghiệm tăng trưởng (Growth Experiments) kèm KPI đo lường cụ thể cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "trend-hunter",
    keywords: /trend|xu hướng|viral|bắt trend|hot|nóng/i,
    defaultTask: (cmd) =>
      `Săn tìm các xu hướng đang nổi liên quan đến ngành và đánh giá mức độ phù hợp thương hiệu cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "content-writer",
    keywords: /viết bài|blog|bài viết|content|nội dung dài|chia sẻ/i,
    defaultTask: (cmd) =>
      `Viết hoàn chỉnh 1 bài nội dung chuẩn giọng văn thương hiệu (có Hook, nội dung giá trị thực tế, CTA) phục vụ mục tiêu: "${cmd}"`,
  },
  {
    slug: "tiktok-manager",
    keywords: /kênh tiktok|chuỗi video|series tiktok|hashtag tiktok|bio/i,
    defaultTask: (cmd) =>
      `Lập chuỗi nội dung TikTok ngắn giữ retention cao kèm caption, 3-5 hashtag mục tiêu và CTA cho: "${cmd}"`,
  },
  {
    slug: "website-manager",
    keywords: /trang chủ|landing page|cro|trải nghiệm|form đăng ký|cập nhật web/i,
    defaultTask: (cmd) =>
      `Đánh giá CRO trang đích/website, đề xuất cấu trúc Above the Fold và CTA thu lead rõ ràng cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "sales-assistant",
    keywords: /tư vấn|báo giá|chốt sale|từ chối|kịch bản sale|nhắn tin chốt/i,
    defaultTask: (cmd) =>
      `Soạn kịch bản tư vấn bán hàng, xử lý từ chối phổ biến và câu hỏi mở chốt lịch hẹn dựa trên bảng giá thật cho: "${cmd}"`,
  },
  {
    slug: "customer-care",
    keywords: /cskh|chăm sóc khách|faq|khiếu nại|hậu mãi|hỗ trợ khách/i,
    defaultTask: (cmd) =>
      `Soạn bộ phản hồi CSKH/FAQ chuẩn chính sách doanh nghiệp và kịch bản chăm sóc sau bán cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "content-critic",
    keywords: /phản biện|review|góp ý|chấm bài|lỗ hổng|sửa bài/i,
    defaultTask: (cmd) =>
      `Phản biện độc lập, chỉ ra các lỗ hổng lập luận/hook/CTA yếu và đề xuất chỉnh sửa cụ thể cho mục tiêu: "${cmd}"`,
  },
  {
    slug: "quality-assurance",
    keywords: /kiểm duyệt|qa|quality gate|tuân thủ|chính sách|nghiệm thu/i,
    defaultTask: (cmd) =>
      `Kiểm định chất lượng theo thang 100 điểm, rà soát rủi ro chính sách nền tảng và tính chính xác thông tin cho: "${cmd}"`,
  },
  {
    slug: "data-analyst",
    keywords: /báo cáo|số liệu|dữ liệu|phân tích hiệu quả|roi|thống kê|analytics/i,
    defaultTask: (cmd) =>
      `Tổng hợp phân tích số liệu thực tế đa kênh, chỉ ra điểm nghẽn chuyển đổi và khuyến nghị hành động cho: "${cmd}"`,
  },
];

/**
 * Selects the best 2..maxSpecialists agents dynamically based on the user's free-form command
 * combined with the Director's strategic recommendations.
 */
export function selectDelegatedSpecialists(
  command: string,
  directorText: string,
  availableSlugs: Set<string>,
  maxSpecialists: number,
  targetChannel: DirectorTargetChannel = "auto",
  executionMode: DirectorExecutionMode = "auto_draft",
): Array<{ slug: string; taskPrompt: string }> {
  if (executionMode === "ideas_only") {
    const chosenIdeasOnly: Array<{ slug: string; taskPrompt: string }> = [];
    const used = new Set<string>(["marketing-director"]);

    if (targetChannel !== "auto") {
      const channelRule = CHANNEL_FORMAT_RULES[targetChannel];
      const channelIdeasOnly = channelRule.specialists
        .filter(
          (s) => !WRITER_PRODUCTION_SLUGS.has(s.slug) && availableSlugs.has(s.slug),
        )
        .slice(0, maxSpecialists)
        .map((s) => ({ slug: s.slug, taskPrompt: s.task(command) }));
      if (channelIdeasOnly.length > 0) {
        return channelIdeasOnly;
      }
    }

    const combined = `${command} ${directorText}`;
    for (const rule of SPECIALIST_ROUTING_RULES) {
      if (chosenIdeasOnly.length >= maxSpecialists) break;
      if (
        used.has(rule.slug) ||
        WRITER_PRODUCTION_SLUGS.has(rule.slug) ||
        !availableSlugs.has(rule.slug)
      ) {
        continue;
      }
      if (rule.keywords.test(combined)) {
        used.add(rule.slug);
        chosenIdeasOnly.push({
          slug: rule.slug,
          taskPrompt: rule.defaultTask(command),
        });
      }
    }

    if (!used.has("idea-generator") && availableSlugs.has("idea-generator")) {
      chosenIdeasOnly.push({
        slug: "idea-generator",
        taskPrompt: `Sinh 5 ý tưởng nội dung chất lượng cao (kèm Hook, CTA, điểm đánh giá) để lưu vào Idea Center cho mục tiêu: "${command}"`,
      });
    }

    return chosenIdeasOnly.slice(0, maxSpecialists);
  }

  if (targetChannel !== "auto") {
    const channelRule = CHANNEL_FORMAT_RULES[targetChannel];
    const locked: Array<{ slug: string; taskPrompt: string }> = [];
    for (const sp of channelRule.specialists) {
      if (locked.length >= maxSpecialists) break;
      if (!availableSlugs.has(sp.slug)) continue;
      locked.push({
        slug: sp.slug,
        taskPrompt: sp.task(command),
      });
    }
    if (locked.length > 0) {
      return locked;
    }
  }

  const combined = `${command} ${directorText}`;
  const chosen: Array<{ slug: string; taskPrompt: string }> = [];
  const used = new Set<string>(["marketing-director"]);

  for (const rule of SPECIALIST_ROUTING_RULES) {
    if (chosen.length >= maxSpecialists) break;
    if (used.has(rule.slug) || !availableSlugs.has(rule.slug)) continue;
    if (rule.keywords.test(combined)) {
      used.add(rule.slug);
      chosen.push({
        slug: rule.slug,
        taskPrompt: rule.defaultTask(command),
      });
    }
  }

  const fallbackOrder = [
    "market-researcher",
    "idea-generator",
    "content-writer",
    "growth-optimizer",
  ];
  for (const slug of fallbackOrder) {
    if (chosen.length >= Math.min(maxSpecialists, 3)) break;
    if (used.has(slug) || !availableSlugs.has(slug)) continue;
    used.add(slug);
    chosen.push({
      slug,
      taskPrompt: `Thực thi phần việc chuyên môn của bạn để hoàn thành mục tiêu: "${command}". Dựa trên định hướng Giám đốc: ${directorText.slice(0, 600)}`,
    });
  }

  return chosen;
}

export function isAgentSleepingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /chế độ ngủ|sleeping|đã chạm ngưỡng|đã dùng \d+\/\d+ lượt hôm nay/i.test(
    msg,
  );
}

function summarizeOutput(
  output: Record<string, unknown> | null,
  fallback: string,
): { summary: string; keyPoints: string[] } {
  if (!output) return { summary: fallback, keyPoints: [] };
  const summary =
    (typeof output.summary === "string" && output.summary) ||
    (typeof output.title === "string" && output.title) ||
    (typeof output.decisionSummary === "string" && output.decisionSummary) ||
    fallback;

  const keyPoints: string[] = [];
  for (const field of [
    "keyPoints",
    "recommendedActions",
    "insights",
    "ideas",
    "storyboard",
    "growthExperiments",
  ]) {
    const val = output[field];
    if (Array.isArray(val)) {
      for (const item of val.slice(0, 3)) {
        if (typeof item === "string") {
          keyPoints.push(item.slice(0, 180));
        } else if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          const text =
            (typeof obj.title === "string" && obj.title) ||
            (typeof obj.action === "string" && obj.action) ||
            (typeof obj.onScreenText === "string" && obj.onScreenText) ||
            (typeof obj.finding === "string" && obj.finding);
          if (text) keyPoints.push(text.slice(0, 180));
        }
      }
      if (keyPoints.length >= 3) break;
    }
  }

  return {
    summary: summary.slice(0, 420),
    keyPoints: keyPoints.slice(0, 4),
  };
}

export interface AgentWorkLogStep {
  stepOrder: number;
  stepType: string;
  toolName: string | null;
  status: string;
  summary: string;
  durationMs: number;
}

export interface AgentWorkLog {
  provider: string;
  modelName: string;
  totalTokens: number;
  estimatedCostUsd: number;
  groundingLoaded: boolean;
  toolsUsed: string[];
  steps: AgentWorkLogStep[];
  fullOutputText: string;
}

function formatReadableAgentOutput(
  output: Record<string, unknown> | null,
): string {
  if (!output) return "";
  const parts: string[] = [];

  if (typeof output.title === "string" && output.title.trim()) {
    parts.push(`📌 Tiêu đề: ${output.title.trim()}`);
  }
  if (
    typeof output.hookFirst3Seconds === "string" &&
    output.hookFirst3Seconds.trim()
  ) {
    parts.push(`⚡ Hook 3s đầu: ${output.hookFirst3Seconds.trim()}`);
  } else if (typeof output.hook === "string" && output.hook.trim()) {
    parts.push(`⚡ Hook: ${output.hook.trim()}`);
  }
  if (typeof output.body === "string" && output.body.trim()) {
    parts.push(`\n${output.body.trim()}`);
  }
  if (Array.isArray(output.storyboard) && output.storyboard.length > 0) {
    const scenes = (output.storyboard as Array<Record<string, unknown>>)
      .slice(0, 8)
      .map(
        (s, idx) =>
          `[Cảnh ${idx + 1} • ${Number(s.durationSec ?? 5)}s]\n- Hình ảnh: ${String(s.visualShot ?? "")}\n- Lời thoại: ${String(s.dialogue ?? "")}\n- Chữ nổi: ${String(s.onScreenText ?? "")}`,
      );
    parts.push(`\n🎬 Phân cảnh Video:\n${scenes.join("\n\n")}`);
  }
  if (Array.isArray(output.ideas) && output.ideas.length > 0) {
    const ideas = (output.ideas as Array<Record<string, unknown>>)
      .slice(0, 6)
      .map(
        (i, idx) =>
          `${idx + 1}. [${String(i.channel ?? "multi")}] ${String(i.title ?? "")} (${Number(i.score ?? 80)}đ)${i.hook ? `\n   Hook: ${String(i.hook)}` : ""}`,
      );
    parts.push(`\n💡 Ý tưởng đề xuất:\n${ideas.join("\n")}`);
  }
  if (typeof output.summary === "string" && output.summary.trim()) {
    parts.push(`📝 Tóm tắt: ${output.summary.trim()}`);
  } else if (
    typeof output.decisionSummary === "string" &&
    output.decisionSummary.trim() &&
    parts.length === 0
  ) {
    parts.push(`📝 Tóm tắt: ${output.decisionSummary.trim()}`);
  }
  if (typeof output.primaryKeyword === "string" && output.primaryKeyword.trim()) {
    parts.push(`🔑 Từ khóa chính: ${output.primaryKeyword.trim()}`);
    if (typeof output.metaTitle === "string" && output.metaTitle.trim()) {
      parts.push(`- Meta Title: ${output.metaTitle.trim()}`);
    }
    if (typeof output.metaDescription === "string" && output.metaDescription.trim()) {
      parts.push(`- Meta Description: ${output.metaDescription.trim()}`);
    }
    if (typeof output.slug === "string" && output.slug.trim()) {
      parts.push(`- Slug: ${output.slug.trim()}`);
    }
    if (Array.isArray(output.headingStructure) && output.headingStructure.length > 0) {
      parts.push(
        `\n📑 Dàn ý SEO:\n${(output.headingStructure as unknown[]).slice(0, 12).map((h) => `- ${String(h)}`).join("\n")}`,
      );
    }
    if (
      Array.isArray(output.internalLinkSuggestions) &&
      output.internalLinkSuggestions.length > 0
    ) {
      parts.push(
        `\n🔗 Internal Link gợi ý:\n${(output.internalLinkSuggestions as unknown[]).slice(0, 8).map((l) => `- ${String(l)}`).join("\n")}`,
      );
    }
  }
  if (Array.isArray(output.insights) && output.insights.length > 0) {
    const ins = (output.insights as Array<Record<string, unknown>>)
      .slice(0, 6)
      .map(
        (x, idx) =>
          `${idx + 1}. ${String(x.finding ?? "")}${x.evidence ? ` (Bằng chứng: ${String(x.evidence)})` : ""}`,
      );
    parts.push(`\n🔎 Phát hiện thị trường:\n${ins.join("\n")}`);
  }
  if (Array.isArray(output.unmetNeeds) && output.unmetNeeds.length > 0) {
    parts.push(
      `\n🎯 Nhu cầu chưa được đáp ứng:\n${(output.unmetNeeds as unknown[]).slice(0, 6).map((u) => `- ${String(u)}`).join("\n")}`,
    );
  }
  if (typeof output.suggestedReply === "string" && output.suggestedReply.trim()) {
    parts.push(`\n💬 Kịch bản tư vấn / phản hồi:\n${output.suggestedReply.trim()}`);
    if (Array.isArray(output.objectionHandlers) && output.objectionHandlers.length > 0) {
      parts.push(
        `\n🛡️ Xử lý từ chối:\n${(output.objectionHandlers as unknown[]).slice(0, 6).map((o) => `- ${String(o)}`).join("\n")}`,
      );
    }
    if (Array.isArray(output.nextSteps) && output.nextSteps.length > 0) {
      parts.push(
        `\n➡️ Bước tiếp theo:\n${(output.nextSteps as unknown[]).slice(0, 6).map((n) => `- ${String(n)}`).join("\n")}`,
      );
    }
  }
  if (Array.isArray(output.keyFindings) && output.keyFindings.length > 0) {
    parts.push(
      `\n📊 Phát hiện số liệu:\n${(output.keyFindings as unknown[]).slice(0, 6).map((k) => `- ${String(k)}`).join("\n")}`,
    );
  }
  if (Array.isArray(output.keyPoints) && output.keyPoints.length > 0) {
    parts.push(
      `\n✅ Điểm chính:\n${(output.keyPoints as unknown[]).slice(0, 6).map((k) => `- ${String(k)}`).join("\n")}`,
    );
  }
  if (
    Array.isArray(output.recommendedActions) &&
    output.recommendedActions.length > 0
  ) {
    const actions = (
      output.recommendedActions as Array<Record<string, unknown>>
    )
      .slice(0, 5)
      .map(
        (a, idx) =>
          `${idx + 1}. [${String(a.priority ?? "medium").toUpperCase()}] ${String(a.action ?? a.title ?? "")}${a.expectedOutcome ? ` → ${String(a.expectedOutcome)}` : ""}`,
      );
    parts.push(`\n📋 Hành động đề xuất:\n${actions.join("\n")}`);
  }
  if (typeof output.cta === "string" && output.cta.trim()) {
    parts.push(`\n👉 CTA: ${output.cta.trim()}`);
  }
  if (Array.isArray(output.hashtags) && output.hashtags.length > 0) {
    const tags = output.hashtags
      .filter((h): h is string => typeof h === "string")
      .slice(0, 10);
    if (tags.length > 0) parts.push(`🏷️ ${tags.join(" ")}`);
  }

  return parts.join("\n").trim().slice(0, 2200);
}

function buildWorkLog(execResult: {
  execution: {
    provider: string;
    modelName: string;
    totalTokens: number;
    estimatedCostUsd: number;
    contextSummary: string | null;
    outputPayload: Record<string, unknown> | null;
  };
  steps: Array<{
    stepOrder: number;
    stepType: string;
    toolName?: string | null;
    status: string;
    summary: string;
    durationMs: number;
  }>;
}): AgentWorkLog {
  const toolsUsed = Array.from(
    new Set(
      execResult.steps
        .filter((s) => s.stepType === "tool_call" && s.toolName)
        .map((s) => s.toolName as string),
    ),
  );
  return {
    provider: execResult.execution.provider,
    modelName: execResult.execution.modelName,
    totalTokens: execResult.execution.totalTokens,
    estimatedCostUsd: execResult.execution.estimatedCostUsd,
    groundingLoaded: Boolean(execResult.execution.contextSummary),
    toolsUsed,
    steps: execResult.steps.map((s) => ({
      stepOrder: s.stepOrder,
      stepType: s.stepType,
      toolName: s.toolName ?? null,
      status: s.status,
      summary: s.summary,
      durationMs: s.durationMs,
    })),
    fullOutputText: formatReadableAgentOutput(
      execResult.execution.outputPayload,
    ),
  };
}

export interface SavedCommandArtifact {
  type: "ideas" | "content" | "report";
  id?: string;
  count?: number;
  title: string;
  roomKey: string;
  href: string;
  label: string;
}

export interface CommandDelegationItem {
  executionId: string;
  agentSlug: string;
  agentName: string;
  role: string;
  status: "completed" | "failed";
  summary: string;
  keyPoints: string[];
  durationMs: number;
  workLog: AgentWorkLog;
  savedArtifact?: SavedCommandArtifact;
}

export interface CommandDirectorPayload {
  executionId: string;
  agentSlug: string;
  agentName: string;
  status: string;
  summary: string;
  keyPoints: string[];
  delegationPlan?: Array<{ slug: string; name: string; reason: string }>;
  durationMs: number;
  workLog: AgentWorkLog;
}

const CHANNEL_PRIMARY_WRITER: Record<
  Exclude<DirectorTargetChannel, "auto">,
  string
> = {
  facebook: "facebook-manager",
  tiktok: "video-creator",
  website: "website-manager",
};

const CHANNEL_DISALLOWED_SLUGS: Record<
  Exclude<DirectorTargetChannel, "auto">,
  Set<string>
> = {
  facebook: new Set(["video-creator", "tiktok-manager", "website-manager"]),
  tiktok: new Set([
    "facebook-manager",
    "website-manager",
    "content-writer",
    "copywriter",
  ]),
  website: new Set(["video-creator", "tiktok-manager", "facebook-manager"]),
};

export function hasDirectArticleWriteIntent(command: string): boolean {
  const norm = normalizeVietnameseText(command);
  if (
    /\b(chi y tuong|chi len y tuong|chi len ke hoach|ideas only|brainstorm)\b/.test(
      norm,
    )
  ) {
    return false;
  }
  return /\b(viet bai|soan bai|tao bai viet|tao bai|len bai|viet blog|viet content|viet seo|write article|write blog|write post)\b/.test(
    norm,
  );
}

/**
 * Resolves the final specialist delegation plan by preferring AI Marketing Director's own
 * deep analysis (`delegatedSpecialists` in outputPayload) when valid, while enforcing channel
 * safety, `ideas_only` mode, and `maxSpecialists` bounds. Falls back to keyword/preset routing
 * only if the Director omitted `delegatedSpecialists`.
 */
export function resolveDirectorDelegatedPlan(params: {
  directorOutput: unknown;
  command: string;
  directorText: string;
  availableAgents: Map<string, { name: string; role: string }>;
  maxSpecialists: number;
  targetChannel: DirectorTargetChannel;
  executionMode: DirectorExecutionMode;
}): Array<{ slug: string; taskPrompt: string; reason: string }> {
  const {
    directorOutput,
    command,
    directorText,
    availableAgents,
    maxSpecialists,
    targetChannel,
    executionMode,
  } = params;

  const outObj =
    typeof directorOutput === "object" && directorOutput !== null
      ? (directorOutput as Record<string, unknown>)
      : null;
  const rawDelegated = Array.isArray(outObj?.delegatedSpecialists)
    ? (outObj.delegatedSpecialists as Array<Record<string, unknown>>)
    : [];

  const disallowedForChannel =
    targetChannel !== "auto" ? CHANNEL_DISALLOWED_SLUGS[targetChannel] : null;
  const chosen: Array<{ slug: string; taskPrompt: string; reason: string }> =
    [];
  const seen = new Set<string>(["marketing-director"]);

  for (const entry of rawDelegated) {
    if (chosen.length >= maxSpecialists) break;
    const slug = typeof entry.slug === "string" ? entry.slug.trim() : "";
    const taskPrompt =
      typeof entry.taskPrompt === "string" ? entry.taskPrompt.trim() : "";
    if (!slug || !taskPrompt || seen.has(slug) || !availableAgents.has(slug)) {
      continue;
    }
    if (executionMode === "ideas_only" && WRITER_PRODUCTION_SLUGS.has(slug)) {
      continue;
    }
    if (disallowedForChannel?.has(slug)) {
      continue;
    }
    seen.add(slug);
    chosen.push({
      slug,
      taskPrompt,
      reason:
        typeof entry.reason === "string" && entry.reason.trim()
          ? entry.reason.trim()
          : "Giám đốc AI điều phối theo phân tích mục tiêu chiến dịch.",
    });
  }

  if (targetChannel === "website" && executionMode === "auto_draft") {
    const required = ["seo-specialist", "website-manager"];
    if (maxSpecialists < required.length || required.some((slug) => !availableAgents.has(slug))) {
      throw new ValidationError("Bản nháp Website cần SEO Specialist, Website Manager và ít nhất 2 lượt chuyên gia.");
    }

    const websiteSteps = CHANNEL_FORMAT_RULES.website.specialists;
    const wantsIdeas = /\b(y tuong|chu de|ideation|ideas)\b/.test(normalizeVietnameseText(command));
    const ideaStep = chosen.find((step) => step.slug === "idea-generator");
    const research = chosen.filter(({ slug }) =>
      !required.includes(slug) &&
      !WRITER_PRODUCTION_SLUGS.has(slug) &&
      (slug === "market-researcher" || slug === "trend-hunter"),
    );
    const stepFor = (slug: string) => ({
      slug,
      taskPrompt: websiteSteps.find((step) => step.slug === slug)!.task(command) +
        (slug === "seo-specialist"
          ? "\nTrả về SEO Brief gồm từ khóa chính, ý định tìm kiếm, dàn ý H2/H3 và URL nội bộ đã xác minh."
          : ""),
      reason: "Bước thực thi cho bản nháp Website.",
    });
    const idea = maxSpecialists >= 3 && availableAgents.has("idea-generator") && (wantsIdeas || ideaStep)
      ? [ideaStep ?? stepFor("idea-generator")]
      : [];
    return [
      ...research.slice(0, maxSpecialists - required.length - idea.length),
      stepFor("seo-specialist"),
      ...idea,
      stepFor("website-manager"),
    ];
  }

  // In auto_draft mode with a fixed channel, guarantee the channel's production writer runs (otherwise no draft is created)
  if (
    chosen.length > 0 &&
    executionMode === "auto_draft" &&
    targetChannel !== "auto" &&
    !chosen.some((c) => WRITER_PRODUCTION_SLUGS.has(c.slug))
  ) {
    const writerSlug = CHANNEL_PRIMARY_WRITER[targetChannel];
    const writerRule = CHANNEL_FORMAT_RULES[targetChannel].specialists.find(
      (s) => s.slug === writerSlug,
    );
    if (availableAgents.has(writerSlug) && writerRule) {
      if (chosen.length >= maxSpecialists) {
        chosen.pop();
      }
      seen.add(writerSlug);
      chosen.push({
        slug: writerSlug,
        taskPrompt: writerRule.task(command),
        reason: "Bắt buộc có AI sản xuất đúng kênh để tạo bài nháp hoàn chỉnh.",
      });
    }
  }

  // In ideas_only mode, ensure idea-generator is included to save ideas to Idea Center
  if (
    chosen.length > 0 &&
    executionMode === "ideas_only" &&
    !seen.has("idea-generator") &&
    availableAgents.has("idea-generator")
  ) {
    if (chosen.length >= maxSpecialists) {
      chosen.pop();
    }
    chosen.push({
      slug: "idea-generator",
      taskPrompt: `Tổng hợp phân tích từ đội ngũ trước đó và sinh 5 ý tưởng chuyên sâu (channel="${targetChannel !== "auto" ? targetChannel : "multi_channel"}") lưu vào Idea Center cho yêu cầu: "${command}"`,
      reason: "Tổng hợp nghiên cứu thành ý tưởng lưu vào Idea Center.",
    });
  }

  if (chosen.length > 0) {
    // Enforce realistic pipeline order: research/intel -> ideation -> production -> QA
    const stageOf = (slug: string) =>
      slug === "idea-generator"
        ? 1
        : WRITER_PRODUCTION_SLUGS.has(slug)
          ? 2
          : slug === "content-critic" || slug === "quality-assurance"
            ? 3
            : 0;
    return chosen
      .slice(0, maxSpecialists)
      .map((c, idx) => ({ c, idx }))
      .sort((a, b) => stageOf(a.c.slug) - stageOf(b.c.slug) || a.idx - b.idx)
      .map(({ c }) => c);
  }

  const fallback = selectDelegatedSpecialists(
    command,
    directorText,
    new Set(availableAgents.keys()),
    maxSpecialists,
    targetChannel,
    executionMode,
  );
  return fallback.map((f) => ({
    ...f,
    reason: "Điều phối theo chuyên môn và kênh mục tiêu.",
  }));
}

export interface PausedStepInfo {
  stepIndex: number;
  totalSteps: number;
  agentSlug: string;
  agentName: string;
  reason: string;
}

export interface WebsiteCommandSources {
  sitemap: "available" | "homepage_only" | "missing_url" | "empty" | "unavailable";
  gsc: "gsc_live" | "workspace_seo_db" | "not_connected" | "empty" | "unavailable";
  news: "available" | "empty" | "unavailable";
}

export interface DirectorCommandResponsePayload {
  websiteSources?: WebsiteCommandSources;
  runId: string;
  status: "completed" | "paused_sleeping" | "failed";
  pausedStep: PausedStepInfo | null;
  command: string;
  executiveSynthesis: string;
  savedArtifacts: SavedCommandArtifact[];
  director: CommandDirectorPayload;
  delegations: CommandDelegationItem[];
  completedAt: string;
}

interface ExactMatchedProduct {
  cleanTitle: string;
  content: string;
  imageUrls: string[];
}

interface CommandCheckpointState {
  executionMode?: DirectorExecutionMode;
  targetCollection?: string;
  cmsIntegrationId?: string;
  cmsSiteName?: string;
  matchedCatalogContext?: string;
  exactMatchedProduct: ExactMatchedProduct | null;
  director: CommandDirectorPayload | null;
  plan: Array<{ slug: string; taskPrompt: string }>;
  topSavedIdea: {
    id: string;
    title: string;
    hook: string;
    cta: string;
  } | null;
  intelligenceNotes?: string[];
  websiteSources?: WebsiteCommandSources;
  delegations: CommandDelegationItem[];
  savedArtifacts: SavedCommandArtifact[];
  executiveSynthesis?: string;
}

export async function executeDirectorCommandPipeline(params: {
  workspaceId: string;
  actor: Parameters<AgentService["executeAgent"]>[0]["actor"];
  actorPermissions: readonly string[];
  correlationId: string;
  input?: {
    command: string;
    targetChannel: DirectorTargetChannel;
    targetCollection?: string;
    executionMode?: DirectorExecutionMode;
    offeringId?: string;
    maxSpecialists: number;
  };
  resumeRunId?: string;
}): Promise<DirectorCommandResponsePayload> {
  const { workspaceId, actor, actorPermissions, correlationId } = params;
  const agentRepo = new AgentRepository();
  const agentService = new AgentService();

  const allAgents = await agentService.listAgents(workspaceId);
  const activeOrSleepingAgents = allAgents.filter(
    (a) => a.status === "active" || a.status === "sleeping",
  );
  const bySlug = new Map(activeOrSleepingAgents.map((a) => [a.slug, a]));

  const director =
    bySlug.get("marketing-director") ?? activeOrSleepingAgents[0] ?? null;
  if (!director) {
    throw new ValidationError(
      "Chưa có AI Agent đang hoạt động trong workspace.",
    );
  }

  let runId: string;
  let command: string;
  let targetChannel: DirectorTargetChannel;
  let selectedTargetCollection: string | undefined;
  let cmsIntegrationId: string | undefined;
  let cmsSiteName: string | undefined;
  let cmsCollectionSchemas:
    | Record<string, CmsCollectionMediaSchema>
    | undefined;
  let executionMode: DirectorExecutionMode = "ideas_only";
  let offeringId: string | undefined;
  let maxSpecialists: number;
  let startStepIndex = 0;

  let matchedCatalogContext: string | undefined;
  let exactMatchedProduct: ExactMatchedProduct | null = null;
  let directorPayload: CommandDirectorPayload | null = null;
  let directorOutputPayload: unknown = null;
  let plan: Array<{ slug: string; taskPrompt: string }> = [];
  let topSavedIdea: CommandCheckpointState["topSavedIdea"] = null;
  let intelligenceNotes: string[] = [];
  let websiteSources: WebsiteCommandSources | undefined;
  let delegations: CommandDelegationItem[] = [];
  let savedArtifacts: SavedCommandArtifact[] = [];

  const actorUserId = actor.type === "user" ? actor.userId : null;
  const actorId =
    actor.type === "user" ? actor.userId : actor.serviceAccountId;

  if (params.resumeRunId) {
    const existingRun = await agentRepo.findCommandRunById(
      workspaceId,
      params.resumeRunId,
    );
    if (!existingRun) {
      throw new NotFoundError("Không tìm thấy phiên chạy Ra lệnh Giám đốc.");
    }
    const state = existingRun.checkpointState as unknown as CommandCheckpointState;
    runId = existingRun.id;
    command = existingRun.command;
    targetChannel = (existingRun.targetChannel as DirectorTargetChannel) ?? "auto";
    selectedTargetCollection = state.targetCollection;
    cmsIntegrationId = state.cmsIntegrationId;
    cmsSiteName = state.cmsSiteName;
    executionMode = state.executionMode ?? "ideas_only";
    offeringId = existingRun.offeringId ?? undefined;
    maxSpecialists = existingRun.maxSpecialists;
    startStepIndex = existingRun.currentStepIndex;
    matchedCatalogContext = state.matchedCatalogContext;
    exactMatchedProduct = state.exactMatchedProduct ?? null;
    directorPayload = state.director ?? null;
    plan = Array.isArray(state.plan) ? state.plan : [];
    topSavedIdea = state.topSavedIdea ?? null;
    if (targetChannel === "website" && !hasPermission(actorPermissions, "content:write")) {
      throw new ForbiddenError("Cần quyền ghi nội dung để tiếp tục lệnh Website.");
    }
    websiteSources = state.websiteSources;
    intelligenceNotes = Array.isArray(state.intelligenceNotes)
      ? [...state.intelligenceNotes]
      : [];
    delegations = Array.isArray(state.delegations) ? [...state.delegations] : [];
    savedArtifacts = Array.isArray(state.savedArtifacts)
      ? [...state.savedArtifacts]
      : [];

    if (existingRun.status === "completed" && directorPayload) {
      return {
        runId,
        status: "completed",
        pausedStep: null,
        command,
        executiveSynthesis:
          "Phiên chạy này đã hoàn tất trước đó.",
        savedArtifacts,
        websiteSources,
        director: directorPayload,
        delegations,
        completedAt: existingRun.updatedAt.toISOString(),
      };
    }

    if (existingRun.status !== "paused_sleeping") {
      throw new ConflictError("Chỉ có thể tiếp tục phiên đang tạm dừng.");
    }
    const pausedAgent = bySlug.get(existingRun.pausedAgentSlug ?? director.slug);
    if (pausedAgent?.status !== "active") {
      throw new ConflictError("AI phụ trách bước này chưa hoạt động. Hãy đổi model hoặc phục hồi AI rồi thử lại.");
    }
    if (!(await agentRepo.claimPausedCommandRun(workspaceId, runId, existingRun.updatedAt))) {
      throw new ConflictError("Phiên chạy đã thay đổi. Hãy kiểm tra tiến trình mới nhất.");
    }
  } else {
    if (!params.input) {
      throw new ValidationError("Thiếu nội dung lệnh giao việc.");
    }
    runId = crypto.randomUUID();
    command = sanitizeUntrustedWebText(params.input.command);
    targetChannel = params.input.targetChannel;
    if (
      params.input.targetCollection &&
      params.input.targetCollection !== "auto"
    ) {
      if (!isAllowedCmsCollection(params.input.targetCollection)) {
        throw new ValidationError(
          `Bảng '${params.input.targetCollection}' thuộc nhóm bảo mật, không được phép AI thao tác.`,
        );
      }
      selectedTargetCollection = params.input.targetCollection.toLowerCase();
    }
    if (targetChannel === "website" && !hasPermission(actorPermissions, "content:write")) {
      throw new ForbiddenError("Cần quyền ghi nội dung để chạy lệnh Website.");
    }
    executionMode = params.input.executionMode ?? "ideas_only";
    offeringId = params.input.offeringId;
    maxSpecialists = params.input.maxSpecialists;

    await agentRepo.createCommandRun({
      id: runId,
      workspaceId,
      createdByUserId: actorUserId,
      command,
      targetChannel,
      offeringId: offeringId ?? null,
      maxSpecialists,
      status: "running",
      currentStepIndex: 0,
      checkpointState: {
        exactMatchedProduct: null,
        director: null,
        plan: [],
        topSavedIdea: null,
        intelligenceNotes: [],
        delegations: [],
        savedArtifacts: [],
      },
    });
  }

  const channelSpec =
    targetChannel !== "auto" ? CHANNEL_FORMAT_RULES[targetChannel] : null;

  const buildCheckpoint = (synthesis?: string): Record<string, unknown> => ({
    executionMode,
    targetCollection: selectedTargetCollection,
    cmsIntegrationId,
    cmsSiteName,
    matchedCatalogContext,
    exactMatchedProduct,
    director: directorPayload,
    plan,
    topSavedIdea,
    intelligenceNotes,
    websiteSources,
    delegations,
    savedArtifacts,
    ...(synthesis ? { executiveSynthesis: synthesis } : {}),
  });

  const pauseAtSleepingStep = async (opts: {
    stepIndex: number;
    agentSlug: string;
    agentName: string;
    reason: string;
  }): Promise<DirectorCommandResponsePayload> => {
    await agentRepo
      .updateCommandRun(workspaceId, runId, {
        status: "paused_sleeping",
        currentStepIndex: opts.stepIndex,
        pausedAgentSlug: opts.agentSlug,
        pausedAgentName: opts.agentName,
        pausedReason: opts.reason,
        checkpointState: buildCheckpoint(),
      });

    reportAgentHandoff({
      workspaceId,
      fromSlug: opts.agentSlug,
      fromName: opts.agentName,
      toSlug: director.slug,
      toName: director.name,
      type: "revise",
      message: `⏸️ Tạm dừng ở Bước ${opts.stepIndex + 1} vì ${opts.agentName} đang ngủ`,
    });

    const fallbackDirector: CommandDirectorPayload = directorPayload ?? {
      executionId: `paused-${runId}`,
      agentSlug: director.slug,
      agentName: director.name,
      status: "sleeping",
      summary: opts.reason,
      keyPoints: [],
      durationMs: 0,
      workLog: {
        provider: director.modelProvider,
        modelName: director.modelName,
        totalTokens: 0,
        estimatedCostUsd: 0,
        groundingLoaded: false,
        toolsUsed: [],
        steps: [],
        fullOutputText: "",
      },
    };

    return {
      runId,
      status: "paused_sleeping",
      pausedStep: {
        stepIndex: opts.stepIndex,
        totalSteps: Math.max(1, plan.length + 1),
        agentSlug: opts.agentSlug,
        agentName: opts.agentName,
        reason: opts.reason,
      },
      command,
      executiveSynthesis: `⏸️ Tạm dừng tại ${opts.agentName} vì AI đang ở chế độ ngủ. Đổi model cho ${opts.agentName} trong Hồ sơ AI rồi bấm "Tiếp tục" để chạy tiếp từ bước này.`,
      savedArtifacts,
      websiteSources,
      director: fallbackDirector,
      delegations,
      completedAt: new Date().toISOString(),
    };
  };

  async function loadWebsiteSources() {
    const relevant = targetChannel === "website" ||
      (targetChannel === "auto" && /seo|website|web|gsc|sitemap|google|từ khóa|blog/i.test(command));
    if (!relevant || process.env.NODE_ENV === "test" || websiteSources) return;

    const profile = await new KnowledgeService().getBusinessProfile(workspaceId)
      .then((value) => ({ ok: true, url: value?.brand?.websiteUrl?.trim() }))
      .catch(() => ({ ok: false, url: undefined }));
    const cleanWebSearchQuery = selectedTargetCollection
      ? command
          .replace(
            /\b(hãy|giúp|tôi|thêm|tạo|viết|lên|đề xuất|mới|cho web|trên web|website|bảng|\d+)\b/gi,
            " ",
          )
          .replace(/\s+/g, " ")
          .trim() || command
      : command;
    const [sitemap, gsc, news, cmsSchema] = await Promise.allSettled([
      profile.url ? discoverWebsiteSitemapUrls(profile.url, 25) : Promise.resolve(null),
      readWorkspaceGscInsights({ workspaceId, days: 28, limit: 15 }),
      fetchWebKnowledgeDigest({ query: cleanWebSearchQuery, maxItems: 5 }),
      inspectWorkspaceWebsiteCmsSchema(
        workspaceId,
        selectedTargetCollection,
        command,
      ),
    ]);
    const sitemapData = sitemap.status === "fulfilled" ? sitemap.value : null;
    const urls = sitemapData?.discoveredUrls ?? [];
    const seo = gsc.status === "fulfilled" ? gsc.value : undefined;
    const newsItems = news.status === "fulfilled" ? news.value.items : [];
    const cmsSchemaData = cmsSchema.status === "fulfilled" ? cmsSchema.value : null;

    websiteSources = {
      sitemap: !profile.ok || sitemap.status === "rejected" ? "unavailable"
        : !profile.url ? "missing_url"
          : urls.length === 0 ? "empty" : sitemapData?.sitemapUrl ? "available" : "homepage_only",
      gsc: !seo ? "unavailable"
        : seo.source === "gsc_live" && !seo.topQueries.length && !seo.quickWins.length
          ? "empty" : seo.source,
      news: news.status === "rejected" ? "unavailable"
        : newsItems.length > 0 ? "available" : "empty",
    };

    if (urls.length > 0) {
      intelligenceNotes.push(sanitizeUntrustedWebText(
        `[${sitemapData?.sitemapUrl ? "Sitemap" : "URL Website tìm được"}] ${urls.slice(0, 15).join(" | ")}`,
      ).slice(0, 950));
    }
    if (seo?.source === "gsc_live") {
      const queries = seo.topQueries.slice(0, 8).map((row) =>
        `${row.query} (${row.clicks} lượt nhấp, vị trí ${row.position.toFixed(1)})`);
      const quickWins = seo.quickWins.slice(0, 6).map((row) =>
        `${row.query} (vị trí ${row.position.toFixed(1)}, ${row.impressions} lượt hiển thị)`);
      if (queries.length || quickWins.length) {
        intelligenceNotes.push(`[GSC trực tiếp, 28 ngày] Từ khóa: ${queries.join(" | ")}. Cơ hội: ${quickWins.join(" | ")}`.slice(0, 950));
      }
    } else if (seo?.source === "workspace_seo_db") {
      intelligenceNotes.push(`[Từ khóa mục tiêu lưu trong workspace] ${seo.topQueries.map((row) => row.query).join(" | ")}`.slice(0, 950));
    }
    if (newsItems.length > 0) {
      intelligenceNotes.push(`[Tin web] ${newsItems.map((item) => `${item.title} (${item.source})`).join(" | ")}`.slice(0, 900));
    }
    if (cmsSchemaData?.schemaSummary) {
      cmsIntegrationId = cmsSchemaData.integrationId;
      cmsSiteName = cmsSchemaData.siteName;
      cmsCollectionSchemas = cmsSchemaData.collectionSchemas;
      intelligenceNotes.push(
        cmsSchemaData.schemaSummary.slice(
          0,
          selectedTargetCollection ? 5600 : 1800,
        ),
      );
      const hasBlogTable = cmsSchemaData.collectionNames.some((c) =>
        ["blog_posts", "posts", "news"].includes(c.toLowerCase()),
      );
      if (!selectedTargetCollection && !hasBlogTable && cmsSchemaData.collectionNames.length > 0) {
        intelligenceNotes.push(
          `[LƯU Ý ĐA BẢNG WEBSITE]: Website "${cmsSchemaData.siteName}" KHÔNG có bảng blog_posts; các bảng dữ liệu công khai thật là: ${cmsSchemaData.collectionNames.join(", ")}. Hãy chọn đúng bảng phù hợp nhất với yêu cầu người dùng và xuất dữ liệu chuẩn cấu trúc trong "cmsPatch" kèm targetCollection (KHÔNG ép viết bài blog HTML 1.500 từ).`,
        );
      }
    }
    // Pre-load existing non-rejected Idea Center titles so EVERY specialist avoids duplicates from Step 1
    try {
      const recentIdeas = await new MarketingRepository().listIdeas(workspaceId);
      const existingIdeaTitles = Array.from(
        new Set(
          recentIdeas
            .filter((row) => row.status !== "rejected" && !row.isDuplicate)
            .map((row) => row.title.trim())
            .filter(Boolean),
        ),
      ).slice(0, 60);
      if (existingIdeaTitles.length > 0) {
        intelligenceNotes.unshift(
          `[DANH SÁCH CẤM TRÙNG — ${existingIdeaTitles.length} Ý TƯỞNG ĐÃ CÓ TRONG TRUNG TÂM Ý TƯỞNG (TUYỆT ĐỐI KHÔNG ĐỀ XUẤT LẠI)]: ${existingIdeaTitles.join(", ")}`.slice(
            0,
            1800,
          ),
        );
      }
    } catch {
      // Non-fatal
    }
    // Live Google Search Grounding pre-research for non-blog factual catalog tables
    if (
      selectedTargetCollection &&
      !["blog_posts", "posts", "news"].includes(selectedTargetCollection)
    ) {
      const verifiedResearch = await researchVerifiedCatalogEntities({
        workspaceId,
        collection: selectedTargetCollection,
        command,
        schemaSummary: cmsSchemaData?.schemaSummary,
      });
      if (verifiedResearch?.verifiedBrief) {
        intelligenceNotes.push(verifiedResearch.verifiedBrief);
      }
    }
    if (selectedTargetCollection) {
      const isBlogCol = ["blog_posts", "posts", "news"].includes(
        selectedTargetCollection,
      );
      intelligenceNotes.push(
        isBlogCol
          ? `[CHỈ ĐỊNH BẢNG ĐÍCH WEBSITE]: Chủ doanh nghiệp đã chọn rõ bảng "${selectedTargetCollection}" — hãy viết bài Blog SEO chuẩn 1.500+ từ kèm đầy đủ category, tags (3-5 thẻ), slug, metaTitle, metaDescription.`
          : `[CHỈ ĐỊNH BẢNG ĐÍCH WEBSITE]: Chủ doanh nghiệp đã chọn rõ bảng dữ liệu "${selectedTargetCollection}" (KHÔNG phải blog_posts). BẮT BUỘC tạo dữ liệu bản ghi mới chuẩn cấu trúc các cột của bảng "${selectedTargetCollection}" trong trường "cmsPatch" (JSON đúng tên cột và kiểu dữ liệu theo [Cấu trúc bảng Database Website thật]), đặt targetCollection="${selectedTargetCollection}" và cmsAction="create".`,
      );
    }
  }

  // Step 0 + Step 1 (Director & Planning) — skipped when resuming at stepIndex >= 1
  if (startStepIndex === 0) {
    let topProductMatches: Awaited<
      ReturnType<KnowledgeService["findTopMatchingProductDocuments"]>
    > = [];
    let kbSectionText = "";

    try {
      const kbService = new KnowledgeService();
      if (offeringId) {
        const profile = await kbService.getBusinessProfile(workspaceId, {
          bypassCache: true,
        });
        const targetOffering = profile.offerings.find(
          (o) => o.id === offeringId,
        );
        if (targetOffering) {
          const erpDocMatches = await kbService
            .findTopMatchingProductDocuments(
              workspaceId,
              targetOffering.sku || targetOffering.name,
              1,
            )
            .catch(() => []);
          const imageUrls = erpDocMatches[0]?.imageUrls ?? [];
          const pricingText = Array.isArray(targetOffering.pricingTiers)
            ? targetOffering.pricingTiers
                .map(
                  (t) =>
                    `${t.name}: ${t.priceVnd !== null ? `${t.priceVnd.toLocaleString("vi-VN")} VNĐ` : t.notes || "Liên hệ"}${t.billingCycle ? ` / ${t.billingCycle}` : ""}`,
                )
                .join("; ")
            : "";
          const featuresText = Array.isArray(targetOffering.features)
            ? targetOffering.features.join("; ")
            : "";
          const exactContent = [
            `Tên sản phẩm / dịch vụ: ${targetOffering.name}`,
            targetOffering.sku ? `Mã SKU: ${targetOffering.sku}` : "",
            pricingText ? `Bảng giá: ${pricingText}` : "",
            targetOffering.summary ? `Mô tả: ${targetOffering.summary}` : "",
            featuresText ? `Đặc điểm nổi bật: ${featuresText}` : "",
            targetOffering.targetAudience
              ? `Khách hàng mục tiêu: ${targetOffering.targetAudience}`
              : "",
            imageUrls.length > 0
              ? `Ảnh sản phẩm (${imageUrls.length}): ${imageUrls.join(", ")}`
              : "",
          ]
            .filter(Boolean)
            .join("\n");

          exactMatchedProduct = {
            cleanTitle: targetOffering.name,
            content: exactContent,
            imageUrls,
          };
          matchedCatalogContext = [
            "--- SẢN PHẨM CHÍNH XÁC ĐƯỢC CHỌN TRỰC TIẾP (CHỈ DÙNG ĐÚNG SẢN PHẨM NÀY) ---",
            `Tiêu đề bắt buộc: ${targetOffering.name}`,
            exactContent,
            "",
            "QUY TẮC BẮT BUỘC:",
            `1. Trường "title" của bài viết BẮT BUỘC giữ nguyên đúng tên sản phẩm: "${targetOffering.name}".`,
            "2. Toàn bộ thông số (giá, mô tả, thuộc tính & thông số sản phẩm) PHẢI lấy chính xác 100% từ dữ liệu trên, tuyệt đối không bịa thêm hoặc lấy nhầm sang sản phẩm khác.",
          ]
            .join("\n")
            .slice(0, 6000);
        }
      }

      if (!exactMatchedProduct) {
        topProductMatches = await kbService.findTopMatchingProductDocuments(
          workspaceId,
          command,
          5,
        );
      }

      if (topProductMatches.length === 1) {
        const erpMatch = topProductMatches[0]!;
        if (targetChannel === "website") {
          matchedCatalogContext = [
            "--- DỮ LIỆU THAM KHẢO TỪ KHO DOANH NGHIỆP (KHÔNG ÉP LÀM TIÊU ĐỀ BÀI SEO) ---",
            `Dịch vụ/Trang liên quan: ${erpMatch.cleanTitle}`,
            erpMatch.doc.content,
            "",
            "QUY TẮC BẮT BUỘC:",
            "1. Giữ nguyên tính chính xác về giá, dịch vụ, địa điểm từ dữ liệu trên (không bịa đặt).",
            "2. KHÔNG dùng tên trang/thương hiệu ở trên làm tiêu đề chung cho toàn bộ ý tưởng hoặc bài SEO — hãy đặt tiêu đề chuẩn SEO bám sát từ khóa lệnh của Giám đốc.",
          ]
            .join("\n")
            .slice(0, 5000);
        } else {
          exactMatchedProduct = {
            cleanTitle: erpMatch.cleanTitle,
            content: erpMatch.doc.content,
            imageUrls: erpMatch.imageUrls,
          };
          matchedCatalogContext = [
            "--- SẢN PHẨM CHÍNH XÁC TỪ KHO SẢN PHẨM DOANH NGHIỆP (CHỈ DÙNG ĐÚNG SẢN PHẨM NÀY) ---",
            `Tiêu đề bắt buộc: ${erpMatch.cleanTitle}`,
            erpMatch.doc.content,
            "",
            "QUY TẮC BẮT BUỘC:",
            `1. Trường "title" của bài viết BẮT BUỘC giữ nguyên đúng tên sản phẩm: "${erpMatch.cleanTitle}".`,
            "2. Toàn bộ thông số (giá, mô tả, thuộc tính & thông số sản phẩm) PHẢI lấy chính xác 100% từ dữ liệu trên, tuyệt đối không bịa hoặc trộn với sản phẩm khác.",
          ]
            .join("\n")
            .slice(0, 5000);
        }
      } else if (topProductMatches.length > 1) {
        matchedCatalogContext = [
          `--- TOP ${topProductMatches.length} SẢN PHẨM KHỚP NHẤT TRONG KHO SẢN PHẨM DOANH NGHIỆP ---`,
          ...topProductMatches.map((m, idx) => {
            const skuLabel = m.doc.title.match(/^\[([^\]]+)\]/)?.[1] ?? "";
            return `[#${idx + 1}${skuLabel ? ` | SKU: ${skuLabel}` : ""} | Tên: ${m.cleanTitle}]\n${m.doc.content.slice(0, 550)}`;
          }),
          "",
          "HƯỚNG DẪN CHỌN SẢN PHẨM:",
          "- Nếu lệnh yêu cầu giới thiệu/bán sản phẩm/dịch vụ: Giám đốc hãy chọn ĐÚNG 1 sản phẩm phù hợp nhất ở trên (ghi rõ mã SKU hoặc Tên sản phẩm trong kế hoạch) để đội sản xuất triển khai và gắn đúng ảnh thật của sản phẩm đó.",
          "- Nếu lệnh thuần túy là bài chia sẻ kiến thức/thương hiệu không bán sản phẩm cụ thể: hãy dùng Kho Tri thức bên dưới và không gượng ép chèn sản phẩm.",
        ]
          .join("\n\n")
          .slice(0, 5500);
      }

      const kbHits = await kbService.searchKnowledge(workspaceId, {
        query: command,
        limit: exactMatchedProduct ? 3 : 5,
        includeUnverifiedWeb: false,
      });
      if (kbHits.length > 0) {
        kbSectionText = [
          "--- DỮ LIỆU KHO TRI THỨC DOANH NGHIỆP ---",
          ...kbHits.map(
            (h, idx) => `[#${idx + 1} | ${h.documentTitle}]\n${h.content}`,
          ),
        ].join("\n\n");
        matchedCatalogContext = matchedCatalogContext
          ? `${matchedCatalogContext}\n\n${kbSectionText}`.slice(0, 6500)
          : kbSectionText.slice(0, 6000);
      }
    } catch {
      // Non-fatal
    }

    await loadWebsiteSources();

    const isFastOneClickOffering = Boolean(
      offeringId && exactMatchedProduct && targetChannel !== "auto",
    );
    // Always honor the user's explicit executionMode choice (ideas_only -> Idea Center; auto_draft -> Content Studio)
    const effectiveMode: DirectorExecutionMode = isFastOneClickOffering
      ? "auto_draft"
      : executionMode;

    if (isFastOneClickOffering) {
      directorPayload = {
        executionId: `fast-${correlationId}`,
        agentSlug: director.slug,
        agentName: director.name,
        status: "completed",
        summary: `Chế độ tạo nhanh 1-chạm cho sản phẩm "${exactMatchedProduct?.cleanTitle ?? ""}" trên kênh ${channelSpec?.label ?? targetChannel}.`,
        keyPoints: [
          `Khóa cứng sản phẩm: ${exactMatchedProduct?.cleanTitle ?? ""}`,
          targetChannel === "website"
            ? "Lập SEO Brief, viết bản nháp Website và kiểm tra chất lượng"
            : `Đi thẳng vào AI quản lý kênh ${targetChannel} & QA Gate`,
        ],
        durationMs: 0,
        workLog: {
          provider: "system",
          modelName: "1-click-fast-path",
          totalTokens: 0,
          estimatedCostUsd: 0,
          groundingLoaded: true,
          toolsUsed: [],
          steps: [],
          fullOutputText: "",
        },
      };
    } else {
      if (director.status === "sleeping") {
        return pauseAtSleepingStep({
          stepIndex: 0,
          agentSlug: director.slug,
          agentName: director.name,
          reason: `💤 '${director.name}' đang ở chế độ ngủ vì model '${director.modelName}' đã chạm ngưỡng lượt dùng.`,
        });
      }

      reportAgentHandoff({
        workspaceId,
        fromSlug: "marketing-director",
        fromName: "Giám đốc điều hành",
        toSlug: director.slug,
        toName: director.name,
        type: "handoff",
        message: `Nhận lệnh mới: "${command.slice(0, 90)}"`,
      });

      const channelInstruction = channelSpec
        ? `\n\nKÊNH XUẤT BẢN ĐÃ CHỌN: ${channelSpec.label}\n${channelSpec.strictInstruction}`
        : "";

      const specialistRoster = activeOrSleepingAgents
        .filter((a) => a.slug !== director.slug)
        .filter((a) =>
          effectiveMode === "ideas_only"
            ? !WRITER_PRODUCTION_SLUGS.has(a.slug)
            : true,
        )
        .map((a) => `- ${a.slug} (${a.name}): ${a.role}`)
        .join("\n");

      const modeInstruction =
        effectiveMode === "ideas_only"
          ? `CHẾ ĐỘ CHẠY: "5 Ý tưởng -> Idea Center" (tuyệt đối KHÔNG chọn các AI sản xuất bài viết cuối như content-writer/copywriter/facebook-manager/website-manager/video-creator/tiktok-manager; hãy chọn 1-${Math.max(1, maxSpecialists - 1)} AI nghiên cứu/SEO/trend phù hợp nhất + bắt buộc có "idea-generator" ở cuối để lưu ý tưởng).`
          : `CHẾ ĐỘ CHẠY: "Viết thẳng bài hoàn chỉnh -> Content Studio" (hãy chọn 2-${maxSpecialists} AI theo đúng trình tự: nghiên cứu/SEO/trend/ý tưởng nếu cần -> AI sản xuất nội dung phù hợp nhất).`;

      let dirExec: Awaited<ReturnType<AgentService["executeAgent"]>>;
      try {
        dirExec = await agentService.executeAgent({
          actor,
          actorPermissions,
          workspaceId,
          agentId: director.id,
          input: {
            input: {
              prompt: `Lệnh trực tiếp từ Chủ doanh nghiệp: "${command}".${channelInstruction}\n\n${modeInstruction}\n\nNHÂN SỰ AI ĐANG CÓ TRONG ĐỘI NGŨ:\n${specialistRoster}\n\nYÊU CẦU PHÂN TÍCH SÂU & ĐIỀU PHỐI:\n1. Phân tích sâu sắc bối cảnh kinh doanh, chân dung khách hàng mục tiêu, nỗi đau/rào cản ẩn sau câu lệnh và nút thắt chuyển đổi cần giải quyết.\n2. BẮT BUỘC điền mảng JSON "delegatedSpecialists" (tối đa ${maxSpecialists} phần tử, KHÔNG được bỏ trống) theo đúng mẫu:\n"delegatedSpecialists": [{ "slug": "<slug chính xác trong danh sách trên>", "taskPrompt": "<nhiệm vụ chi tiết, đo lường được giao riêng cho AI đó sát với lệnh>", "reason": "<lý do cụ thể vì sao chọn AI này>" }].`,
              goal: command,
            },
            context:
              intelligenceNotes.length > 0
                ? `${matchedCatalogContext ? `${matchedCatalogContext}\n\n` : ""}--- DỮ LIỆU WEBSITE / GSC / XU HƯỚNG THẬT VỪA NẠP ---\n${intelligenceNotes.join("\n")}`.slice(
                    0,
                    8500,
                  )
                : matchedCatalogContext,
          },
          correlationId,
        });
      } catch (err) {
        if (isAgentSleepingError(err)) {
          return pauseAtSleepingStep({
            stepIndex: 0,
            agentSlug: director.slug,
            agentName: director.name,
            reason:
              err instanceof Error
                ? err.message
                : `💤 '${director.name}' đã chuyển sang chế độ ngủ.`,
          });
        }
        throw err;
      }

      const dirSummary = summarizeOutput(
        dirExec.execution.outputPayload,
        dirExec.execution.decisionSummary ||
          dirExec.execution.errorMessage ||
          "Giám đốc đã lập kế hoạch triển khai.",
      );

      if (dirExec.execution.status !== "completed") {
        const refreshedDirector = await agentRepo.findAgentById(
          workspaceId,
          director.id,
        );
        if (refreshedDirector?.status === "sleeping") {
          return pauseAtSleepingStep({
            stepIndex: 0,
            agentSlug: director.slug,
            agentName: director.name,
            reason:
              dirExec.execution.errorMessage ||
              `💤 '${director.name}' đã chuyển sang chế độ ngủ do chạm hạn mức.`,
          });
        }

        await agentRepo
          .updateCommandRun(workspaceId, runId, {
            status: "failed",
            currentStepIndex: 0,
            pausedAgentSlug: director.slug,
            pausedAgentName: director.name,
            pausedReason:
              dirExec.execution.errorMessage ||
              "Giám đốc Marketing chưa thể thực thi lệnh này.",
          })
          .catch(() => {});

        return {
          runId,
          status: "failed",
          pausedStep: null,
          command,
          executiveSynthesis:
            dirExec.execution.errorMessage ||
            "Giám đốc Marketing chưa thể thực thi lệnh này.",
          savedArtifacts: [],
          websiteSources,
          director: {
            executionId: dirExec.execution.id,
            agentSlug: director.slug,
            agentName: director.name,
            status: dirExec.execution.status,
            summary: dirExec.execution.errorMessage || dirSummary.summary,
            keyPoints: dirSummary.keyPoints,
            durationMs: dirExec.execution.durationMs,
            workLog: buildWorkLog(dirExec),
          },
          delegations: [],
          completedAt: new Date().toISOString(),
        };
      }

      directorOutputPayload = dirExec.execution.outputPayload;
      directorPayload = {
        executionId: dirExec.execution.id,
        agentSlug: director.slug,
        agentName: director.name,
        status: dirExec.execution.status,
        summary: dirSummary.summary,
        keyPoints: dirSummary.keyPoints,
        durationMs: dirExec.execution.durationMs,
        workLog: buildWorkLog(dirExec),
      };

      if (!exactMatchedProduct && topProductMatches.length > 1 && targetChannel !== "website") {
        const dirText = normalizeVietnameseText(
          `${JSON.stringify(dirExec.execution.outputPayload ?? {})} ${dirSummary.summary} ${dirSummary.keyPoints.join(" ")}`,
        );
        const chosen =
          topProductMatches.find((m) => {
            const sku = m.doc.title.match(/^\[([^\]]+)\]/)?.[1];
            if (sku && dirText.includes(normalizeVietnameseText(sku))) {
              return true;
            }
            const normTitle = normalizeVietnameseText(m.cleanTitle);
            return normTitle.length >= 8 && dirText.includes(normTitle);
          }) ?? topProductMatches[0]!;

        exactMatchedProduct = {
          cleanTitle: chosen.cleanTitle,
          content: chosen.doc.content,
          imageUrls: chosen.imageUrls,
        };
        const lockedBlock = [
          "--- SẢN PHẨM CHÍNH XÁC GIÁM ĐỐC ĐÃ CHỐT (CHỈ DÙNG ĐÚNG SẢN PHẨM NÀY) ---",
          `Tiêu đề bắt buộc: ${chosen.cleanTitle}`,
          chosen.doc.content,
          "",
          "QUY TẮC BẮT BUỘC:",
          `1. Trường "title" của bài viết BẮT BUỘC giữ nguyên đúng tên sản phẩm: "${chosen.cleanTitle}".`,
          "2. Toàn bộ thông số (giá, mô tả, thuộc tính & thông số sản phẩm) PHẢI lấy chính xác 100% từ dữ liệu trên, tuyệt đối không bịa hoặc trộn với sản phẩm khác.",
        ].join("\n");
        matchedCatalogContext = kbSectionText
          ? `${lockedBlock}\n\n${kbSectionText}`.slice(0, 6500)
          : lockedBlock.slice(0, 5500);
      }
    }

    if (targetChannel === "website" && effectiveMode === "auto_draft" &&
      (maxSpecialists < 2 || !bySlug.has("seo-specialist") || !bySlug.has("website-manager"))) {
      await agentRepo.updateCommandRun(workspaceId, runId, {
        status: "failed",
        checkpointState: buildCheckpoint(),
      });
      throw new ValidationError("Bản nháp Website cần SEO Specialist, Website Manager và ít nhất 2 lượt chuyên gia.");
    }

    const resolvedPlan = isFastOneClickOffering && targetChannel !== "website"
      ? selectDelegatedSpecialists(
          command,
          `${directorPayload.summary} ${directorPayload.keyPoints.join(" ")}`,
          new Set(bySlug.keys()),
          maxSpecialists,
          targetChannel,
          effectiveMode,
        )
          .filter((p) => p.slug !== "idea-generator")
          .slice(0, 1)
          .map((p) => ({
            ...p,
            reason: "Chế độ tạo nhanh 1-chạm theo sản phẩm đã chọn.",
          }))
      : resolveDirectorDelegatedPlan({
          directorOutput: directorOutputPayload,
          command,
          directorText: `${directorPayload.summary} ${directorPayload.keyPoints.join(" ")}`,
          availableAgents: new Map(
            activeOrSleepingAgents.map((a) => [
              a.slug,
              { name: a.name, role: a.role },
            ]),
          ),
          maxSpecialists,
          targetChannel,
          executionMode: effectiveMode,
        });

    const isNonBlogSelectedTable = Boolean(
      targetChannel === "website" &&
        selectedTargetCollection &&
        !["blog_posts", "posts", "news"].includes(selectedTargetCollection),
    );

    plan = resolvedPlan.map(({ slug, taskPrompt }) => {
      if (!isNonBlogSelectedTable || !selectedTargetCollection) {
        return { slug, taskPrompt };
      }
      if (slug === "market-researcher" || slug === "trend-hunter") {
        return {
          slug,
          taskPrompt: `ĐÂY KHÔNG PHẢI NGHIÊN CỨU BÀI BLOG CHUNG CHUNG. Chủ doanh nghiệp đang muốn bổ sung bản ghi mới cho bảng "${selectedTargetCollection}" trên Website theo yêu cầu: "${command}". Hãy đọc kỹ [BẢNG TRA CỨU KHÓA NGOẠI], [DỮ LIỆU ĐÃ TỒN TẠI TRONG BẢNG "${selectedTargetCollection}"] và [DỮ LIỆU ĐÃ KIỂM CHỨNG QUA GOOGLE SEARCH] để đề xuất các thực thể/sản phẩm/mục CÓ THẬT 100%, chưa tồn tại trên website, có nhu cầu tìm kiếm cao và khớp đúng cấu trúc bảng "${selectedTargetCollection}".`,
        };
      }
      if (slug === "seo-specialist") {
        return {
          slug,
          taskPrompt: `ĐÂY KHÔNG PHẢI BÀI BLOG. Chủ doanh nghiệp đang muốn tạo dữ liệu mới cho bảng "${selectedTargetCollection}" theo yêu cầu: "${command}". Hãy đọc kỹ [BẢNG TRA CỨU KHÓA NGOẠI] và [DỮ LIỆU ĐÃ TỒN TẠI TRONG BẢNG "${selectedTargetCollection}"] trong ngữ cảnh để: (1) Đối chiếu tránh trùng với các bản ghi đã có; (2) Chỉ đề xuất các thực thể CÓ THẬT, XÁC THỰC ĐƯỢC (nhân vật chính thức trong nguyên tác, tác phẩm/tác giả/sản phẩm có thật) — TUYỆT ĐỐI CẤM bịa đặt tên nhân vật hoặc thực thể giả không tồn tại; (3) Đề xuất tên gọi, slug chuẩn SEO và từ khóa định vị đồng bộ 100% phong cách bảng "${selectedTargetCollection}".`,
        };
      }
      if (slug === "idea-generator") {
        return {
          slug,
          taskPrompt: `ĐÂY KHÔNG PHẢI Ý TƯỞNG BÀI BLOG. Chủ doanh nghiệp đang chọn bảng dữ liệu "${selectedTargetCollection}" trên Website cho yêu cầu: "${command}". BẮT BUỘC đọc kỹ [BẢNG TRA CỨU KHÓA NGOẠI], [DỮ LIỆU ĐÃ TỒN TẠI TRONG BẢNG "${selectedTargetCollection}"] và các bản ghi mẫu JSON thật trong ngữ cảnh để đề xuất tối đa 5 phương án bản ghi mới cho bảng "${selectedTargetCollection}" (đặt channel="website"). QUY TẮC BẮT BUỘC: (1) CHỐNG BỊA ĐẶT (ANTI-HALLUCINATION): Nếu bảng là danh mục thực thể có thật (nhân vật phim/truyện, phim, diễn viên, tác giả, công nghệ...), CHỈ đề xuất các thực thể CÓ THẬT 100% trong nguyên tác/thực tế mà bạn chắc chắn tồn tại (kèm đúng tên gốc nếu biết). TUYỆT ĐỐI KHÔNG tự chế tên nghe giống thật để cho đủ 5 ý tưởng; (2) Tiêu đề (title) phải đặt đúng chuẩn tên gọi của bảng "${selectedTargetCollection}", KHÔNG đặt kiểu bài blog "Top 5 / Hướng dẫn..."; (3) Bám sát 100% yêu cầu "${command}" và TUYỆT ĐỐI không trùng với danh sách đã tồn tại.`,
        };
      }
      if (slug === "website-manager") {
        return {
          slug,
          taskPrompt: `ĐÂY KHÔNG PHẢI BÀI BLOG 1.500 TỪ. Chủ doanh nghiệp đã chọn đích danh bảng "${selectedTargetCollection}" cho yêu cầu: "${command}". BẮT BUỘC đọc kỹ [BẢNG TRA CỨU KHÓA NGOẠI], [DỮ LIỆU ĐÃ TỒN TẠI TRONG BẢNG "${selectedTargetCollection}"] và 2 bản ghi mẫu JSON thực tế trong ngữ cảnh. Xuất 1 bản ghi hoàn chỉnh cho bảng "${selectedTargetCollection}" trong trường "cmsPatch" (JSON chứa ĐÚNG tên từng cột, kiểu dữ liệu, đúng ID khóa ngoại tra từ bảng tham chiếu, bỏ qua id/created_at), đặt targetCollection="${selectedTargetCollection}", cmsAction="create". QUY TẮC BẮT BUỘC: (1) Chỉ viết về thực thể CÓ THẬT 100% trong nguyên tác/thực tế, TUYỆT ĐỐI KHÔNG bịa nhân vật/thông tin sai lệch; (2) TUYỆT ĐỐI KHÔNG tự bịa đường dẫn ảnh giả (như *_sample.webp) — nếu chưa có ảnh thật hãy đặt imgUrl=null.`,
        };
      }
      return { slug, taskPrompt };
    });
    directorPayload.delegationPlan = resolvedPlan.map((p) => ({
      slug: p.slug,
      name: bySlug.get(p.slug)?.name ?? p.slug,
      reason: p.reason,
    }));

    await agentRepo
      .updateCommandRun(workspaceId, runId, {
        currentStepIndex: 1,
        checkpointState: buildCheckpoint(),
      })
      .catch(() => {});
  }

  await loadWebsiteSources();

  const marketingRepo = new MarketingRepository();
  const marketingService = createMarketingService();

  async function runAutoQaGate(
    contentId: string,
    fromSlug: string,
    fromName: string,
  ): Promise<{ score: number; verdict: string } | null> {
    if (process.env.NODE_ENV === "test") return null;
    try {
      reportAgentHandoff({
        workspaceId,
        fromSlug,
        fromName,
        toSlug: "quality-assurance",
        toName: "AI Quality Assurance",
        type: "handoff",
        message: "🛡️ Chuyển bản nháp sang QA chấm điểm Quality Gate 100đ!",
      });
      let reviewRes = await marketingService.reviewContent({
        actor,
        actorPermissions,
        workspaceId,
        contentId,
        correlationId,
      });
      if (reviewRes.review.finalDecision === "REVISE") {
        try {
          reportAgentHandoff({
            workspaceId,
            fromSlug: "quality-assurance",
            fromName: "AI Quality Assurance",
            toSlug: fromSlug,
            toName: fromName,
            type: "revise",
            message: `🔄 Đạt ${reviewRes.review.totalScore}/100đ — tự động chỉnh sửa nâng điểm!`,
          });
          const revised = await marketingService.reviseContent({
            actor,
            actorPermissions,
            workspaceId,
            contentId,
            correlationId,
          });
          if (revised.review) {
            reviewRes = { ...reviewRes, review: revised.review };
          }
        } catch {
          // Non-fatal
        }
      }
      return {
        score: reviewRes.review.totalScore,
        verdict: reviewRes.review.finalDecision,
      };
    } catch {
      return null;
    }
  }

  const startPlanIdx = Math.max(0, startStepIndex - 1);
  for (let idx = startPlanIdx; idx < plan.length; idx++) {
    const item = plan[idx]!;
    const specialist = bySlug.get(item.slug);
    if (!specialist) continue;
    if (targetChannel === "website" && specialist.slug === "website-manager" &&
      plan.some((step) => step.slug === "seo-specialist") &&
      !delegations.some((step) => step.agentSlug === "seo-specialist" && step.status === "completed")) {
      break;
    }

    if (specialist.status === "sleeping") {
      return pauseAtSleepingStep({
        stepIndex: idx + 1,
        agentSlug: specialist.slug,
        agentName: specialist.name,
        reason: `💤 '${specialist.name}' đang ở chế độ ngủ vì model '${specialist.modelName}' đã chạm ngưỡng lượt dùng.`,
      });
    }

    const intelligenceHandoffNote =
      intelligenceNotes.length > 0
        ? `\n\nDữ liệu SEO / Sitemap / Từ khóa hot vừa thu thập được từ đội ngũ trước đó (BẮT BUỘC kế thừa):\n${intelligenceNotes.join("\n")}`
        : "";

    const ideaHandoffNote =
      topSavedIdea && specialist.slug !== "idea-generator"
        ? `\n\nÝ tưởng điểm cao nhất được chọn từ Idea Generator để bạn triển khai trực tiếp:\n- Tiêu đề: "${topSavedIdea.title}"${topSavedIdea.hook ? `\n- Hook gợi ý: ${topSavedIdea.hook}` : ""}${topSavedIdea.cta ? `\n- CTA gợi ý: ${topSavedIdea.cta}` : ""}`
        : "";

    reportAgentHandoff({
      workspaceId,
      fromSlug:
        topSavedIdea && specialist.slug !== "idea-generator"
          ? "idea-generator"
          : director.slug,
      fromName:
        topSavedIdea && specialist.slug !== "idea-generator"
          ? "AI Idea Generator"
          : director.name,
      toSlug: specialist.slug,
      toName: specialist.name,
      type: "handoff",
      message:
        topSavedIdea && specialist.slug !== "idea-generator"
          ? `📋 Chuyển ý tưởng top "${topSavedIdea.title.slice(0, 65)}" sang sản xuất!`
          : `📋 Giám đốc giao việc: ${item.taskPrompt.slice(0, 100)}`,
    });

    let existingIdeasGuardNote = "";
    if (specialist.slug === "idea-generator") {
      try {
        const recentIdeas = await marketingRepo.listIdeas(workspaceId);
        const existingIdeaTitles = Array.from(
          new Set(
            recentIdeas
              .filter((row) => row.status !== "rejected" && !row.isDuplicate)
              .map((row) => row.title.trim())
              .filter(Boolean),
          ),
        ).slice(0, 50);
        if (existingIdeaTitles.length > 0) {
          existingIdeasGuardNote = `\n\n[Ý TƯỞNG ĐÃ CÓ SẴN TRONG TRUNG TÂM Ý TƯỞNG (${existingIdeaTitles.length} mục) — KIỂM CHỨNG TRƯỚC KHI VIẾT, TUYỆT ĐỐI KHÔNG ĐỀ XUẤT TRÙNG]:\n${existingIdeaTitles.join(", ")}`;
        }
      } catch {
        // Non-fatal
      }
    }

    let spExec: Awaited<ReturnType<AgentService["executeAgent"]>>;
    try {
      spExec = await agentService.executeAgent({
        actor,
        actorPermissions,
        workspaceId,
        agentId: specialist.id,
        input: {
          input: {
            prompt: `${existingIdeasGuardNote ? `${existingIdeasGuardNote}\n\n` : ""}${item.taskPrompt}${intelligenceHandoffNote}${ideaHandoffNote}\n\nĐịnh hướng từ Giám đốc Marketing:\n${directorPayload?.summary ?? ""}`.slice(
              0,
              19_500,
            ),
            topic: topSavedIdea?.title ?? command,
            ...(specialist.slug === "idea-generator" ? { desiredCount: 5 } : {}),
          },
          context: matchedCatalogContext,
        },
        correlationId,
      });
    } catch (err) {
      if (isAgentSleepingError(err)) {
        return pauseAtSleepingStep({
          stepIndex: idx + 1,
          agentSlug: specialist.slug,
          agentName: specialist.name,
          reason:
            err instanceof Error
              ? err.message
              : `💤 '${specialist.name}' đã chuyển sang chế độ ngủ.`,
        });
      }
      const errMessage =
        err instanceof Error
          ? err.message
          : `${specialist.name} gặp lỗi khi thực thi.`;
      await agentRepo
        .updateCommandRun(workspaceId, runId, {
          status: "failed",
          currentStepIndex: idx + 1,
          pausedAgentSlug: specialist.slug,
          pausedAgentName: specialist.name,
          pausedReason: errMessage,
          checkpointState: buildCheckpoint(),
        })
        .catch(() => {});
      throw err;
    }

    const websiteBrief = targetChannel === "website" && specialist.slug === "seo-specialist"
      ? seoBriefOutputSchema.safeParse(spExec.execution.outputPayload)
      : undefined;
    const requiresBrief = websiteBrief !== undefined &&
      plan.some((step) => step.slug === "website-manager");
    const ok = spExec.execution.status === "completed" &&
      (!requiresBrief || websiteBrief.success);

    if (!ok) {
      const refreshedSpecialist = await agentRepo.findAgentById(
        workspaceId,
        specialist.id,
      );
      if (refreshedSpecialist?.status === "sleeping") {
        return pauseAtSleepingStep({
          stepIndex: idx + 1,
          agentSlug: specialist.slug,
          agentName: specialist.name,
          reason:
            spExec.execution.errorMessage ||
            `💤 '${specialist.name}' đã chuyển sang chế độ ngủ do chạm hạn mức.`,
        });
      }
    }

    const spSum = summarizeOutput(
      spExec.execution.outputPayload,
      spExec.execution.decisionSummary ||
        spExec.execution.errorMessage ||
        "Đã hoàn tất phần việc được giao.",
    );

    if (
      ok &&
      specialist.slug !== "idea-generator" &&
      !WRITER_PRODUCTION_SLUGS.has(specialist.slug)
    ) {
      const note = `[${specialist.name}]: ${spSum.summary}${spSum.keyPoints.length > 0 ? ` | Điểm chính: ${spSum.keyPoints.join("; ")}` : ""}`;
      intelligenceNotes.push(note.slice(0, 900));
      if (websiteBrief?.success) {
        const brief = websiteBrief.data;
        intelligenceNotes.push(sanitizeUntrustedWebText([
          "[SEO Brief]",
          `Từ khóa: ${brief.primaryKeyword.slice(0, 150)} | Ý định: ${brief.searchIntent}`,
          `Slug: ${brief.slug}`,
          `Dàn ý: ${brief.headingStructure.slice(0, 10).map((heading) => heading.slice(0, 110)).join(" | ")}`,
          `Liên kết gợi ý: ${brief.internalLinkSuggestions.slice(0, 4).map((link) => link.slice(0, 150)).join(" | ")}`,
          `FAQ: ${brief.faqQuestions?.slice(0, 3).map((question) => question.slice(0, 120)).join(" | ") ?? ""}`,
        ].join("\n")).slice(0, 2200));
      }
    }

    let savedArtifact: SavedCommandArtifact | undefined;
    if (ok && spExec.execution.outputPayload) {
      const out = spExec.execution.outputPayload as Record<string, unknown>;
      try {
        if (specialist.slug === "idea-generator" && Array.isArray(out.ideas)) {
          const rawIdeas = out.ideas as Array<Record<string, unknown>>;
          const normalizedTitles = rawIdeas
            .map((i) =>
              typeof i.title === "string"
                ? normalizeVietnameseText(i.title)
                : "",
            )
            .filter(Boolean);
          const existingSet =
            await marketingRepo.findExistingNormalizedIdeaTitles(
              workspaceId,
              normalizedTitles,
            );
          const batch = rawIdeas
            .filter(
              (i) => typeof i.title === "string" && i.title.trim().length >= 4,
            )
            .slice(0, 6)
            .reduce<
              Array<{
                workspaceId: string;
                campaignId: null;
                title: string;
                normalizedTitle: string;
                channel: string;
                targetPersona: string;
                hook: string;
                cta: string;
                score: number;
                rationale: string;
                isDuplicate: boolean;
                status: string;
                executionId: string;
              }>
            >((acc, i) => {
              const title = String(i.title).trim().slice(0, 220);
              const norm = normalizeVietnameseText(title);
              // Prevent saving identical titles in the same batch OR already in Idea Center
              if (
                existingSet.has(norm) ||
                acc.some((item) => item.normalizedTitle === norm)
              ) {
                return acc;
              }
              existingSet.add(norm);
              acc.push({
                workspaceId,
                campaignId: null,
                title,
                normalizedTitle: norm,
                channel:
                  targetChannel !== "auto"
                    ? targetChannel
                    : typeof i.channel === "string"
                      ? i.channel
                      : "multi_channel",
                targetPersona:
                  typeof i.targetPersona === "string" ? i.targetPersona : "",
                hook: typeof i.hook === "string" ? i.hook : "",
                cta: typeof i.cta === "string" ? i.cta : "",
                score:
                  typeof i.score === "number"
                    ? Math.min(100, Math.max(0, Math.round(i.score)))
                    : 80,
                rationale: (() => {
                  const base =
                    typeof i.rationale === "string" ? i.rationale.trim() : "";
                  if (
                    selectedTargetCollection &&
                    !["blog_posts", "posts", "news"].includes(
                      selectedTargetCollection,
                    )
                  ) {
                    const tag = `[Bảng Website: ${selectedTargetCollection}]`;
                    return base.includes(tag)
                      ? base
                      : `${tag}${base ? ` ${base}` : ""}`;
                  }
                  return base;
                })(),
                isDuplicate: false,
                status: "new",
                executionId: spExec.execution.id,
              });
              return acc;
            }, []);
          const isTargetNonBlogCollection =
            Boolean(selectedTargetCollection) &&
            selectedTargetCollection !== "blog_posts" &&
            selectedTargetCollection !== "posts" &&
            selectedTargetCollection !== "news";
          let finalBatch = batch;
          if (
            selectedTargetCollection &&
            isTargetNonBlogCollection &&
            cmsIntegrationId &&
            batch.length > 0
          ) {
            const candidateNames: string[] = [];
            for (const item of batch) {
              const t = item.title.trim();
              if (t) candidateNames.push(t);
              const prefix = t.split(/\s+[-–—:|]\s+/)[0]?.trim();
              if (prefix && prefix.length >= 2 && prefix !== t) {
                candidateNames.push(prefix);
              }
            }
            const dupMatches = await checkWebsiteCmsDuplicates({
              workspaceId,
              integrationId: cmsIntegrationId,
              collection: selectedTargetCollection,
              candidateNames,
            });
            if (dupMatches.length > 0) {
              const dupNormSet = new Set(
                dupMatches.map((m) =>
                  m.name
                    .toLowerCase()
                    .normalize("NFD")
                    .replace(/[\u0300-\u036f]/g, "")
                    .replace(/đ/g, "d")
                    .trim(),
                ),
              );
              finalBatch = batch.filter((item) => {
                const tNorm = item.title
                  .toLowerCase()
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "")
                  .replace(/đ/g, "d")
                  .trim();
                const prefixNorm =
                  tNorm.split(/\s+[-–—:|]\s+/)[0]?.trim() ?? tNorm;
                return !dupNormSet.has(tNorm) && !dupNormSet.has(prefixNorm);
              });
            }
          }
          const rawCandidateCount = rawIdeas.filter(
            (i) => typeof i.title === "string" && i.title.trim().length >= 4,
          ).length;
          const dupFilteredCount = Math.max(
            0,
            rawCandidateCount - finalBatch.length,
          );
          let factRejected: Array<{ title: string; reason: string }> = [];
          // Live Google Search Fact-Check Gate before saving non-blog catalog ideas
          if (
            selectedTargetCollection &&
            isTargetNonBlogCollection &&
            finalBatch.length > 0
          ) {
            const factChecked = await factCheckCatalogCandidates({
              workspaceId,
              collection: selectedTargetCollection,
              command,
              candidates: finalBatch,
            });
            factRejected = factChecked.rejected;
            finalBatch = factChecked.kept;
          }
          const filterBadges: string[] = [];
          if (dupFilteredCount > 0) {
            filterBadges.push(`đã tự loại ${dupFilteredCount} bản trùng`);
          }
          if (factRejected.length > 0) {
            filterBadges.push(
              `đã tự loại ${factRejected.length} bản sai sự thật`,
            );
          }
          if (filterBadges.length > 0) {
            spSum.keyPoints.unshift(
              `🛡️ Bộ lọc chất lượng: ${filterBadges.join(" · ")}${factRejected.length > 0 ? ` (${factRejected.map((r) => `${r.title}: ${r.reason}`).join("; ").slice(0, 220)})` : ""}`,
            );
          }
          if (finalBatch.length > 0) {
            const saved = await marketingRepo.createIdeasBatch(
              targetChannel === "website" ? finalBatch.slice(0, 5) : finalBatch,
            );
            const best = [...saved].sort((a, b) => b.score - a.score)[0];
            if (best) {
              topSavedIdea = {
                id: best.id,
                title: best.title,
                hook: best.hook,
                cta: best.cta,
              };
            }
            const filterSuffix =
              filterBadges.length > 0 ? ` (${filterBadges.join(", ")})` : "";
            savedArtifact = {
              type: "ideas",
              count: saved.length,
              title: `Đã lưu ${saved.length} ý tưởng mới${filterSuffix}`,
              roomKey: "strategy",
              href: "/idea-center",
              label:
                targetChannel === "website"
                  ? `Đã lưu ${saved.length}/5 ý tưởng${filterSuffix} · Mở Idea Center`
                  : `Mở Idea Center (+${saved.length})`,
            };
          } else if (rawCandidateCount > 0) {
            savedArtifact = {
              type: "ideas",
              count: 0,
              title: `Không lưu thêm (${filterBadges.join(", ") || "tất cả đều đã tồn tại"})`,
              roomKey: "strategy",
              href: "/idea-center",
              label: `0 ý tưởng mới · ${filterBadges.join(", ")}`,
            };
          }
        } else if (
          [
            "content-writer",
            "copywriter",
            "facebook-manager",
            "website-manager",
          ].includes(specialist.slug) &&
          typeof out.body === "string" &&
          out.body.trim().length > 20
        ) {
          const channel =
            targetChannel !== "auto"
              ? targetChannel
              : specialist.slug === "website-manager"
                ? "website"
                : "facebook";
          const title = exactMatchedProduct
            ? exactMatchedProduct.cleanTitle.slice(0, 220)
            : typeof out.title === "string" && out.title.trim()
              ? out.title.trim().slice(0, 220)
              : `[AI Draft] ${command.slice(0, 120)}`;
          const rawMeta =
            typeof out.meta === "object" && out.meta !== null
              ? (out.meta as Record<string, unknown>)
              : {};
          const seoMeta: Record<string, unknown> = {};
          const pickStr = (k: string) => {
            const v =
              typeof out[k] === "string"
                ? out[k]
                : typeof rawMeta[k] === "string"
                  ? rawMeta[k]
                  : "";
            return typeof v === "string" ? v.trim() : "";
          };
          const metaTitle = pickStr("metaTitle");
          const metaDescription = pickStr("metaDescription");
          const focusKeyword = pickStr("focusKeyword");
          const rawSlug = pickStr("slug");
          const targetCollection = pickStr("targetCollection");
          const cmsAction = pickStr("cmsAction");
          const toSeoSlug = (input: string) =>
            input
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[đĐ]/g, "d")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, "")
              .slice(0, 120);

          if (metaTitle) {
            seoMeta.metaTitle = metaTitle.slice(0, 160);
          } else if (channel === "website") {
            seoMeta.metaTitle = title.slice(0, 65);
          }
          if (metaDescription)
            seoMeta.metaDescription = metaDescription.slice(0, 320);
          if (focusKeyword) {
            seoMeta.focusKeyword = focusKeyword.slice(0, 120);
            seoMeta.primaryKeyword = focusKeyword.slice(0, 120);
          }
          const resolvedSlug =
            channel === "website"
              ? toSeoSlug(rawSlug || title)
              : rawSlug.slice(0, 200);
          if (resolvedSlug) seoMeta.slug = resolvedSlug;
          if (targetCollection) seoMeta.targetCollection = targetCollection;
          if (cmsAction) seoMeta.cmsAction = cmsAction;
          const rawCategory =
            typeof out.category === "string" && out.category.trim()
              ? out.category.trim()
              : out.cmsPatch &&
                  typeof out.cmsPatch === "object" &&
                  !Array.isArray(out.cmsPatch) &&
                  typeof (out.cmsPatch as Record<string, unknown>).category ===
                    "string"
                ? String((out.cmsPatch as Record<string, unknown>).category).trim()
                : "";
          if (rawCategory) seoMeta.category = rawCategory.slice(0, 80);

          const resolvedTargetCol = (
            selectedTargetCollection ||
            targetCollection ||
            ""
          )
            .trim()
            .toLowerCase();
          const isNonBlogCmsCreate =
            channel === "website" &&
            Boolean(resolvedTargetCol) &&
            isAllowedCmsCollection(resolvedTargetCol) &&
            !["blog_posts", "posts", "news"].includes(resolvedTargetCol);

          let rawCmsPatch =
            out.cmsPatch &&
            typeof out.cmsPatch === "object" &&
            !Array.isArray(out.cmsPatch)
              ? (out.cmsPatch as Record<string, unknown>)
              : null;
          if (
            !rawCmsPatch &&
            isNonBlogCmsCreate &&
            typeof out.body === "string" &&
            out.body.trim().startsWith("{")
          ) {
            try {
              const parsedBody = JSON.parse(out.body.trim()) as unknown;
              if (
                parsedBody &&
                typeof parsedBody === "object" &&
                !Array.isArray(parsedBody)
              ) {
                rawCmsPatch = parsedBody as Record<string, unknown>;
              }
            } catch {
              // ignore
            }
          }

          if (isNonBlogCmsCreate && cmsIntegrationId) {
            const proposedRecord: Record<string, unknown> = rawCmsPatch
              ? { ...rawCmsPatch }
              : {
                  title,
                  ...(typeof out.hook === "string" && out.hook.trim()
                    ? { summary: out.hook.trim() }
                    : {}),
                  description: out.body.trim(),
                };
            delete proposedRecord.id;
            delete proposedRecord.created_at;
            delete proposedRecord.id_author;
            for (const imgField of ["imgUrl", "img_url", "thumbnail_url", "banner"] as const) {
              const v = proposedRecord[imgField];
              if (
                typeof v === "string" &&
                /(?:_sample\.|example\.com|placeholder|dummy|your-domain)/i.test(v)
              ) {
                proposedRecord[imgField] = null;
              }
            }
            seoMeta.cmsUpdateTarget = {
              integrationId: cmsIntegrationId,
              collection: resolvedTargetCol,
              action: "create",
              siteName: cmsSiteName,
              proposedData: proposedRecord,
            };
          }

          const cleanedBody = isNonBlogCmsCreate && rawCmsPatch
            ? JSON.stringify(rawCmsPatch, null, 2)
            : channel === "website"
              ? out.body
                  .replace(/<h1\b[^>]*>[\s\S]*?<\/h1>\s*/gi, "")
                  .trim()
              : out.body.trim();

          const created =
            await marketingRepo.createContentWithInitialVersion({
              workspaceId,
              campaignId: null,
              ideaId: topSavedIdea?.id ?? null,
              title,
              channel,
              hook: typeof out.hook === "string" ? out.hook : "",
              body: cleanedBody,
              cta: typeof out.cta === "string" ? out.cta : "",
              hashtags: Array.isArray(out.hashtags)
                ? out.hashtags.filter((h): h is string => typeof h === "string")
                : [],
              seoMeta,
              createdByType: "agent",
              createdById: actorId,
              createdByUserId: actorUserId,
              executionId: spExec.execution.id,
            });
          // Generate/attach image FIRST so appendContentVersion happens BEFORE Quality Gate.
          // Skip redundant 16:9 auto-banner if the target Website table declares NO single-image field
          // (e.g. categories/authors/plans with mediaFields=[], or ai_galleries which uses folder upload).
          const targetColSchema = resolvedTargetCol
            ? cmsCollectionSchemas?.[resolvedTargetCol]
            : undefined;
          const skipAutoBannerForTable =
            isNonBlogCmsCreate &&
            Boolean(targetColSchema) &&
            !targetColSchema!.mediaFields.some((f) => f.type === "image");

          if (process.env.NODE_ENV !== "test" && !skipAutoBannerForTable) {
            try {
              const productImageUrls: string[] = exactMatchedProduct
                ? [...exactMatchedProduct.imageUrls]
                : [];
              if (productImageUrls.length === 0 && matchedCatalogContext) {
                const urlMatches = matchedCatalogContext.match(
                  /https?:\/\/[^\s,)\]]+/gi,
                );
                if (urlMatches) {
                  for (const u of urlMatches) {
                    if (!productImageUrls.includes(u)) {
                      productImageUrls.push(u);
                    }
                  }
                }
              }
              await marketingService.generateImageForContent({
                actor,
                actorPermissions,
                workspaceId,
                contentId: created.item.id,
                correlationId,
                preferredImageUrls:
                  productImageUrls.length > 0 ? productImageUrls : undefined,
              });
            } catch {
              // Non-fatal
            }
          }
          const qa = await runAutoQaGate(
            created.item.id,
            specialist.slug,
            specialist.name,
          );
          savedArtifact = {
            type: "content",
            id: created.item.id,
            title: created.item.title,
            roomKey: "production",
            href: `/content-studio?selected=${created.item.id}`,
            label: qa
              ? `Mở bài (${qa.verdict === "PASS" ? "Chờ duyệt" : qa.verdict === "REVISE" ? "Cần sửa" : "QA không đạt"} · ${qa.score}/100)`
              : "Đã lưu bản nháp · Chưa có kết quả QA",
          };
        } else if (
          ["video-creator", "tiktok-manager"].includes(specialist.slug) &&
          Array.isArray(out.storyboard) &&
          out.storyboard.length > 0
        ) {
          const scenes = out.storyboard as Array<Record<string, unknown>>;
          const body = scenes
            .map(
              (s, sIdx) =>
                `[Cảnh ${sIdx + 1} - ${Number(s.durationSec ?? 5)}s]\nHình ảnh: ${String(s.visualShot ?? "")}\nLời thoại: ${String(s.dialogue ?? "")}\nChữ nổi: ${String(s.onScreenText ?? "")}`,
            )
            .join("\n\n");
          const title =
            typeof out.title === "string" && out.title.trim()
              ? out.title.trim().slice(0, 220)
              : `[Kịch bản 9:16] ${command.slice(0, 110)}`;
          const hook3s =
            typeof out.hookFirst3Seconds === "string"
              ? out.hookFirst3Seconds
              : "";
          const ctaText = typeof out.cta === "string" ? out.cta : "";
          const tags = Array.isArray(out.hashtags)
            ? out.hashtags.filter((h): h is string => typeof h === "string")
            : [];

          let renderedVideoId: string | null = null;
          if (process.env.NODE_ENV !== "test" && scenes.length >= 2) {
            try {
              const mp4Scenes = scenes.slice(0, 8).map((s, sIdx) => ({
                sceneNumber: sIdx + 1,
                durationSec: Math.min(
                  12,
                  Math.max(3, Number(s.durationSec ?? 5)),
                ),
                visualShot: String(s.visualShot ?? `Cảnh ${sIdx + 1}`).slice(
                  0,
                  350,
                ),
                dialogue:
                  String(s.dialogue ?? s.onScreenText ?? title)
                    .trim()
                    .slice(0, 450) || title.slice(0, 120),
                onScreenText: String(
                  s.onScreenText ?? s.dialogue ?? title,
                )
                  .trim()
                  .slice(0, 120),
                imageUrl: "",
              }));
              const mp4 = await renderVerticalMp4Video({
                workspaceId,
                input: {
                  title: title.slice(0, 140),
                  platform: "tiktok",
                  voiceId: "vi-VN-HoaiMyNeural",
                  bgMusicEnabled: true,
                  brandName: "AI Marketing OS",
                  hookFirst3Seconds: hook3s.slice(0, 200),
                  caption: `${title}\n\n${hook3s}`.slice(0, 1200),
                  hashtags:
                    tags.length > 0 ? tags.slice(0, 10) : ["#tiktok", "#reels"],
                  cta: ctaText.slice(0, 180),
                  scenes: mp4Scenes,
                },
              });
              renderedVideoId = mp4.id;
            } catch {
              // Non-fatal
            }
          }

          const created =
            await marketingRepo.createContentWithInitialVersion({
              workspaceId,
              campaignId: null,
              ideaId: topSavedIdea?.id ?? null,
              title,
              channel: "tiktok",
              hook: hook3s,
              body,
              cta: ctaText,
              hashtags: tags,
              seoMeta: renderedVideoId
                ? { slug: `video:${renderedVideoId}` }
                : {},
              createdByType: "agent",
              createdById: actorId,
              createdByUserId: actorUserId,
              executionId: spExec.execution.id,
            });
          if (process.env.NODE_ENV !== "test") {
            try {
              const productImageUrls: string[] = exactMatchedProduct
                ? [...exactMatchedProduct.imageUrls]
                : [];
              if (productImageUrls.length === 0 && matchedCatalogContext) {
                const urlMatches = matchedCatalogContext.match(
                  /https?:\/\/[^\s,)\]]+/gi,
                );
                if (urlMatches) {
                  for (const u of urlMatches) {
                    if (!productImageUrls.includes(u)) {
                      productImageUrls.push(u);
                    }
                  }
                }
              }
              await marketingService.generateImageForContent({
                actor,
                actorPermissions,
                workspaceId,
                contentId: created.item.id,
                correlationId,
                preferredImageUrls:
                  productImageUrls.length > 0 ? productImageUrls : undefined,
              });
            } catch {
              // Non-fatal
            }
          }
          const qa = await runAutoQaGate(
            created.item.id,
            specialist.slug,
            specialist.name,
          );
          savedArtifact = {
            type: "content",
            id: created.item.id,
            title: created.item.title,
            roomKey: "production",
            href: `/content-studio?selected=${created.item.id}`,
            label: renderedVideoId
              ? qa
                ? `🎬 Video .MP4 (${qa.verdict} ${qa.score}đ)`
                : "🎬 Xem Video .MP4 trong Studio"
              : qa
                ? `Mở kịch bản (${qa.verdict} ${qa.score}đ)`
                : "Mở kịch bản trong Studio",
          };
        } else if (
          process.env.NODE_ENV !== "test" &&
          [
            "market-researcher",
            "seo-specialist",
            "sales-assistant",
            "customer-care",
            "data-analyst",
            "lead-generation",
            "growth-optimizer",
          ].includes(specialist.slug)
        ) {
          const readableBody = formatReadableAgentOutput(out);
          if (readableBody.trim().length > 60) {
            const kbService = new KnowledgeService();
            const reportKb = await kbService.ensureNamedKnowledgeBase(
              workspaceId,
              {
                slug: "director-reports",
                name: "Báo cáo Chuyên gia & Giám đốc AI",
                category: "ai_reports",
                description:
                  "Tự động lưu báo cáo nghiên cứu thị trường, SEO, kịch bản sale/CSKH và phân tích từ lệnh Giám đốc AI.",
              },
            );
            const reportTitle = `[${specialist.name}] ${command.slice(0, 120)}`;
            await kbService.upsertKnowledgeDocument(
              actor,
              workspaceId,
              {
                knowledgeBaseId: reportKb.id,
                title: reportTitle,
                sourceType: "manual_text",
                content: `# ${reportTitle}\n- Lệnh gốc: ${command}\n- Thời gian: ${new Date().toISOString().slice(0, 16).replace("T", " ")}\n\n${readableBody}`.slice(
                  0,
                  18_000,
                ),
                tags: ["director-report", specialist.slug],
                scope: "global",
                trustTier: "curated",
                confidenceScore: 85,
                sourceKey: `director-report:${runId}:${specialist.slug}`,
              },
              correlationId,
            );
            savedArtifact = {
              type: "report",
              title: reportTitle,
              roomKey: "intelligence",
              href: "/knowledge",
              label: `📄 Xem báo cáo ${specialist.name}`,
            };
          }
        }
      } catch {
        // Non-fatal
      }
    }

    if (savedArtifact) {
      savedArtifacts.push(savedArtifact);
    }

    delegations.push({
      executionId: spExec.execution.id,
      agentSlug: specialist.slug,
      agentName: specialist.name,
      role: specialist.role,
      status: ok ? "completed" : "failed",
      summary: spSum.summary,
      keyPoints: spSum.keyPoints,
      durationMs: spExec.execution.durationMs,
      workLog: buildWorkLog(spExec),
      savedArtifact,
    });

    await agentRepo
      .updateCommandRun(workspaceId, runId, {
        currentStepIndex: idx + 2,
        checkpointState: buildCheckpoint(),
      })
      .catch(() => {});

    reportAgentHandoff({
      workspaceId,
      fromSlug: specialist.slug,
      fromName: specialist.name,
      toSlug: director.slug,
      toName: director.name,
      type: ok ? "approve" : "revise",
      message: ok
        ? `✅ Báo cáo xong: ${spSum.summary.slice(0, 110)}`
        : `⚠️ Cần xem lại: ${spSum.summary.slice(0, 100)}`,
    });
  }

  const completedCount = delegations.filter(
    (d) => d.status === "completed",
  ).length;
  let executiveSynthesis =
    savedArtifacts.length > 0
      ? executionMode === "ideas_only" && !offeringId
        ? `Hoàn tất ${completedCount}/${delegations.length} chuyên gia và đã lưu ý tưởng mới vào Trung tâm Ý tưởng (Idea Center). Hãy vào Idea Center chọn bài ưng ý rồi bấm "Viết bài trong Studio"!`
        : `Hoàn tất ${completedCount}/${delegations.length} chuyên gia và đã tự động lưu ${savedArtifacts.length} sản phẩm nháp (chờ bạn duyệt trước khi xuất bản).`
      : `Hoàn tất ${completedCount}/${delegations.length} chuyên gia theo chỉ đạo của Giám đốc Marketing.`;

  let finalStatus: "completed" | "failed" = "completed";
  if (targetChannel === "website") {
    const ideasRequested = executionMode === "ideas_only" && !offeringId;
    const ideaCount = savedArtifacts.find((artifact) => artifact.type === "ideas")?.count ?? 0;
    const draft = savedArtifacts.find((artifact) => artifact.type === "content");
    const seoFailed = delegations.some((step) =>
      step.agentSlug === "seo-specialist" && step.status === "failed");
    finalStatus = (ideasRequested ? ideaCount > 0 : Boolean(draft)) ? "completed" : "failed";
    executiveSynthesis = ideasRequested
      ? `Đã lưu ${ideaCount}/5 ý tưởng Website vào Idea Center.`
      : draft?.label ?? (seoFailed
        ? "SEO Specialist chưa hoàn tất SEO Brief. Phiên chạy dừng trước bước viết bài."
        : "Phiên chạy chưa lưu được bản nháp Website vào Content Studio.");
  }

  // Final Executive Review: AI Marketing Director reviews the team's actual outputs (including Website channel & resumed runs)
  if (
    process.env.NODE_ENV !== "test" &&
    delegations.length >= 2 &&
    completedCount > 0 &&
    director.status !== "sleeping"
  ) {
    try {
      const teamDigest = delegations
        .map(
          (d, i) =>
            `${i + 1}. ${d.agentName} (${d.status}): ${d.summary}${d.keyPoints.length > 0 ? ` | Điểm chính: ${d.keyPoints.slice(0, 3).join("; ")}` : ""}`,
        )
        .join("\n");
      const artifactsDigest =
        savedArtifacts.length > 0
          ? savedArtifacts.map((a) => `- ${a.title} (${a.label})`).join("\n")
          : "Chưa tạo artifact mới.";

      const reviewExec = await agentService.executeAgent({
        actor,
        actorPermissions,
        workspaceId,
        agentId: director.id,
        input: {
          input: {
            prompt: `Với vai trò AI Marketing Director, hãy NGHIỆM THU kết quả thực thi cho lệnh: "${command}".\n\nKẾT QUẢ TỪ ĐỘI NGŨ:\n${teamDigest}\n\nTÀI SẢN ĐÃ LƯU:\n${artifactsDigest}\n\nQUY TẮC NHANH: Đã có đủ dữ liệu ở trên, KHÔNG gọi thêm bất kỳ tool nào — trả về JSON ngay trong 1 lượt. Hãy viết tóm tắt nghiệm thu ngắn gọn (3-5 câu trong trường "summary") nêu rõ: (1) Đội ngũ đã đạt được gì sát với lệnh, (2) Điểm cần lưu ý hoặc chỉnh thêm nếu có, (3) Bước tiếp theo để Chủ doanh nghiệp duyệt cuối.`,
            goal: command,
          },
          context: matchedCatalogContext,
        },
        correlationId,
        externalSignal: AbortSignal.timeout(35_000),
      });

      if (reviewExec.execution.status === "completed") {
        const revOut = (reviewExec.execution.outputPayload ?? {}) as Record<
          string,
          unknown
        >;
        const fullRevSummary =
          (typeof revOut.summary === "string" && revOut.summary.trim()) ||
          (typeof revOut.decisionSummary === "string" &&
            revOut.decisionSummary.trim()) ||
          reviewExec.execution.decisionSummary?.trim() ||
          "";
        if (fullRevSummary.length > 20) {
          executiveSynthesis = fullRevSummary.slice(0, 1200);
        }
      }
    } catch {
      // Non-fatal: keep deterministic executiveSynthesis
    }
  }

  await agentRepo
    .updateCommandRun(workspaceId, runId, {
      status: finalStatus,
      currentStepIndex: plan.length + 1,
      pausedAgentSlug: null,
      pausedAgentName: null,
      pausedReason: null,
      checkpointState: buildCheckpoint(executiveSynthesis),
    })
    .catch(() => {});

  await recordAuditLog({
    workspaceId,
    actorType: actor.type === "user" ? "user" : "service",
    actorId,
    action: "agents.director_command_delegated",
    resourceType: "ai_agent",
    resourceId: director.id,
    correlationId,
    metadata: {
      runId,
      resumed: Boolean(params.resumeRunId),
      command: command.slice(0, 180),
      delegatedSlugs: delegations.map((d) => d.agentSlug),
      savedArtifactsCount: savedArtifacts.length,
    },
  });

  return {
    runId,
    status: finalStatus,
    pausedStep: null,
    command,
    executiveSynthesis,
    savedArtifacts,
    websiteSources,
    director: directorPayload!,
    delegations,
    completedAt: new Date().toISOString(),
  };
}
