import { z } from "zod";
import { isValidIanaTimeZone } from "@/lib/utils";

export const marketingChannelSchema = z.enum([
  "facebook",
  "tiktok",
  "website",
  "landing_page",
]);

export const runResearchSchema = z.object({
  topic: z.string().trim().min(3, "Chủ đề nghiên cứu tối thiểu 3 ký tự.").max(300),
  marketSegment: z.string().trim().max(200).default(""),
  context: z.string().trim().max(4000).optional(),
});

export const createTrendSchema = z.object({
  title: z.string().trim().min(3).max(200),
  topic: z.string().trim().min(2).max(160),
  sourceName: z.string().trim().max(120).default("Manual Entry"),
  sourceUrl: z
    .string()
    .trim()
    .url()
    .max(400)
    .refine(
      (val) => /^https?:\/\//i.test(val),
      "URL nguồn phải sử dụng giao thức http:// hoặc https://.",
    )
    .nullable()
    .optional(),
  brandRelevanceScore: z.number().int().min(0).max(100).default(75),
  summary: z.string().trim().max(2000).default(""),
  verified: z.boolean().default(false),
});

export const runTrendDiscoverySchema = z.object({
  topic: z.string().trim().min(3).max(300),
  context: z.string().trim().max(4000).optional(),
});

export const updateTrendStatusSchema = z.object({
  status: z.enum(["new", "shortlisted", "used", "dismissed"]),
});

export const createCampaignSchema = z
  .object({
    name: z.string().trim().min(2, "Tên chiến dịch tối thiểu 2 ký tự.").max(140),
    objective: z.string().trim().max(500).default(""),
    targetAudience: z.string().trim().max(300).default(""),
    channels: z.array(marketingChannelSchema).min(1).default(["facebook"]),
    status: z.enum(["planning", "active", "paused", "completed"]).default("planning"),
    startDate: z.string().datetime().nullable().optional(),
    endDate: z.string().datetime().nullable().optional(),
  })
  .refine(
    (data) => {
      if (data.startDate && data.endDate) {
        return new Date(data.endDate).getTime() >= new Date(data.startDate).getTime();
      }
      return true;
    },
    {
      message: "Ngày kết thúc chiến dịch phải lớn hơn hoặc bằng ngày bắt đầu.",
      path: ["endDate"],
    },
  );

export const generateIdeasSchema = z.object({
  topic: z.string().trim().min(3, "Chủ đề ý tưởng tối thiểu 3 ký tự.").max(300),
  desiredCount: z.number().int().min(1).max(15).default(10),
  campaignId: z.string().trim().min(1).nullable().optional(),
  context: z.string().trim().max(4000).optional(),
});

export const updateIdeaStatusSchema = z.object({
  status: z.enum(["new", "selected", "in_production", "rejected"]),
});

const contentVisualBriefSchema = z.object({
  agentSlug: z.enum(["visual-designer", "thumbnail-designer"]),
  agentName: z.string().trim().min(1).max(120),
  decisionSummary: z.string().trim().max(1000),
  summary: z.string().trim().max(4000),
  keyPoints: z.array(z.string().trim()).max(12),
  recommendedActions: z
    .array(
      z.object({
        priority: z.enum(["high", "medium", "low"]),
        action: z.string().trim(),
        expectedOutcome: z.string().trim(),
      }),
    )
    .max(10),
  executionId: z.string().trim().optional(),
  imageUrl: z.string().trim().max(500).optional(),
  imageSource: z.enum(["ai_imagen", "brand_compositor"]).optional(),
  imagePrompt: z.string().trim().max(2000).optional(),
  imageNote: z.string().trim().max(500).optional(),
});

const contentSeoMetaSchema = z
  .object({
    primaryKeyword: z.string().trim().max(200).optional(),
    metaTitle: z.string().trim().max(120).optional(),
    metaDescription: z.string().trim().max(300).optional(),
    slug: z.string().trim().max(140).optional(),
    visualBrief: contentVisualBriefSchema.optional(),
  })
  .default({});

export const createContentSchema = z.object({
  mode: z.enum(["ai", "manual"]).default("ai"),
  title: z.string().trim().min(3).max(220).optional(),
  prompt: z.string().trim().min(3).max(4000).optional(),
  channel: marketingChannelSchema.default("facebook"),
  targetAudience: z.string().trim().max(300).optional(),
  campaignId: z.string().trim().min(1).nullable().optional(),
  ideaId: z.string().trim().min(1).nullable().optional(),
  hook: z.string().trim().max(1000).default(""),
  body: z.string().trim().max(20_000).default(""),
  cta: z.string().trim().max(500).default(""),
  hashtags: z.array(z.string().trim().min(1)).max(20).default([]),
  seoMeta: contentSeoMetaSchema,
});

export const createContentVersionSchema = z.object({
  title: z.string().trim().min(3).max(220),
  hook: z.string().trim().max(1000).default(""),
  body: z.string().trim().min(20, "Nội dung tối thiểu 20 ký tự.").max(20_000),
  cta: z.string().trim().max(500).default(""),
  hashtags: z.array(z.string().trim().min(1)).max(20).default([]),
  seoMeta: contentSeoMetaSchema,
  changeSummary: z.string().trim().max(300).default("Chỉnh sửa thủ công"),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(1000).default(""),
});

export const scheduleCalendarSchema = z.object({
  contentItemId: z.string().trim().min(1),
  scheduledFor: z.string().datetime("Thời điểm đăng phải đúng định dạng ISO datetime."),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(isValidIanaTimeZone, "Múi giờ IANA không hợp lệ.")
    .default("Asia/Ho_Chi_Minh"),
  notes: z.string().trim().max(500).default(""),
});

export const createSeoKeywordSchema = z.object({
  keyword: z.string().trim().min(2).max(160),
  searchIntent: z
    .enum(["informational", "commercial", "transactional", "navigational"])
    .default("commercial"),
  topicCluster: z.string().trim().max(160).default(""),
  priority: z.enum(["high", "medium", "low"]).default("medium"),
  targetUrl: z.string().trim().max(300).nullable().optional(),
  notes: z.string().trim().max(600).default(""),
});

export const generateSeoBriefSchema = z.object({
  seedKeyword: z.string().trim().min(2, "Từ khóa gốc tối thiểu 2 ký tự.").max(160),
  keywordId: z.string().trim().min(1).nullable().optional(),
  context: z.string().trim().max(4000).optional(),
});

export type RunResearchInput = z.infer<typeof runResearchSchema>;
export type CreateTrendInput = z.infer<typeof createTrendSchema>;
export type RunTrendDiscoveryInput = z.infer<typeof runTrendDiscoverySchema>;
export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;
export type GenerateIdeasInput = z.infer<typeof generateIdeasSchema>;
export type CreateContentInput = z.infer<typeof createContentSchema>;
export type CreateContentVersionInput = z.infer<typeof createContentVersionSchema>;
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;
export type ScheduleCalendarInput = z.infer<typeof scheduleCalendarSchema>;
export type CreateSeoKeywordInput = z.infer<typeof createSeoKeywordSchema>;
export type GenerateSeoBriefInput = z.infer<typeof generateSeoBriefSchema>;
