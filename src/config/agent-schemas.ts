import { z } from "zod";

export const AGENT_SCHEMA_KEYS = [
  "general_marketing_v1",
  "research_report_v1",
  "idea_batch_v1",
  "content_draft_v1",
  "seo_brief_v1",
  "video_script_v1",
  "crm_guidance_v1",
  "content_critique_v1",
  "analytics_report_v1",
  "visual_brief_v1",
] as const;

export type AgentSchemaKey = (typeof AGENT_SCHEMA_KEYS)[number];

export const generalMarketingInputSchema = z.object({
  prompt: z.string().trim().min(3, "Yêu cầu phải có ít nhất 3 ký tự.").max(20000),
  context: z.string().trim().max(12000).optional(),
  language: z.enum(["vi", "en"]).default("vi"),
});

export const generalMarketingOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  summary: z.string().min(1).max(4000),
  keyPoints: z.array(z.string().min(1)).min(1).max(12),
  recommendedActions: z
    .array(
      z.object({
        priority: z.enum(["high", "medium", "low"]),
        action: z.string().min(1),
        expectedOutcome: z.string().min(1),
      }),
    )
    .min(1)
    .max(10),
  delegatedSpecialists: z
    .array(
      z.object({
        slug: z.string().min(1).max(60),
        taskPrompt: z.string().min(1).max(1200),
        reason: z.string().max(400).nullish(),
      }),
    )
    .max(6)
    .nullish(),
  visualSpec: z
    .object({
      aspectRatio: z.string().max(20).nullish(),
      colorPaletteHex: z.array(z.string().max(20)).max(6).nullish(),
      onImageText: z.string().max(140).nullish(),
      imageGenPromptEn: z.string().max(1200).nullish(),
      negativePrompt: z.string().max(400).nullish(),
    })
    .nullish(),
  confidence: z.number().min(0).max(1),
});

export const researchReportInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  marketSegment: z.string().trim().max(300).optional(),
});

export const researchReportOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  topic: z.string().min(1).max(300),
  insights: z
    .array(
      z.object({
        finding: z.string().min(1),
        evidence: z.string().min(1),
        brandRelevanceScore: z.number().int().min(0).max(100),
      }),
    )
    .min(1)
    .max(12),
  unmetNeeds: z.array(z.string().min(1)).max(10),
  sources: z.array(
    z.object({
      title: z.string().min(1),
      reference: z.string().min(1),
      verified: z.boolean(),
    }),
  ),
  limitations: z.array(z.string()).max(8).default([]),
});

export const ideaBatchInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  desiredCount: z.number().int().min(1).max(20).default(10),
});

export const ideaBatchOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  ideas: z
    .array(
      z.object({
        title: z.string().min(1),
        channel: z.enum(["facebook", "tiktok", "website", "multi_channel"]),
        targetPersona: z.string().min(1),
        hook: z.string().min(1),
        cta: z.string().min(1),
        score: z.number().int().min(0).max(100),
        rationale: z.string().min(1),
      }),
    )
    .min(1)
    .max(20),
  topSelectedTitles: z.array(z.string().min(1)).min(1).max(5),
  deduplicationNote: z.string().min(1),
});

export const contentDraftInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  channel: z
    .enum(["facebook", "tiktok", "website", "landing_page"])
    .default("facebook"),
  targetAudience: z.string().trim().max(500).optional(),
});

export const contentDraftOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  title: z.string().min(1).max(300),
  channel: z.string().min(1).max(50),
  hook: z.string().min(1).max(1000),
  body: z.string().min(10).max(20000),
  cta: z.string().min(1).max(500),
  hashtags: z.array(z.string()).max(20).default([]),
  assumptions: z.array(z.string()).max(10).default([]),
  metaTitle: z.string().max(180).nullish(),
  metaDescription: z.string().max(350).nullish(),
  focusKeyword: z.string().max(150).nullish(),
  slug: z.string().max(220).nullish(),
  targetCollection: z.string().max(60).nullish(),
  cmsAction: z.enum(["create", "update"]).nullish(),
  cmsPatch: z.record(z.string(), z.unknown()).nullish(),
  firstCommentCta: z.string().max(600).nullish(),
  recommendedPostTime: z.string().max(80).nullish(),
  abVariants: z
    .array(
      z.object({
        label: z.string().max(40),
        hook: z.string().max(400),
        cta: z.string().max(300).nullish(),
      }),
    )
    .max(3)
    .nullish(),
});

export const seoBriefInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  seedKeyword: z.string().trim().max(200).optional(),
});

export const seoBriefOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  primaryKeyword: z.string().min(1),
  searchIntent: z.enum([
    "informational",
    "commercial",
    "transactional",
    "navigational",
  ]),
  secondaryKeywords: z.array(z.string().min(1)).max(20),
  topicCluster: z.string().min(1),
  metaTitle: z.string().min(5).max(80),
  metaDescription: z.string().min(10).max(180),
  slug: z.string().min(2).max(100),
  headingStructure: z.array(z.string().min(1)).min(2).max(25),
  internalLinkSuggestions: z.array(z.string()).max(10).default([]),
  technicalRecommendations: z.array(z.string()).max(10).default([]),
  schemaMarkupType: z.string().max(80).nullish(),
  eeatRequirements: z.array(z.string()).max(8).nullish(),
  faqQuestions: z.array(z.string()).max(8).nullish(),
  cannibalizationCheck: z.string().max(400).nullish(),
});

export const videoScriptInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  durationSeconds: z.number().int().min(10).max(300).default(45),
});

export const videoScriptOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  assetStatus: z.literal("SCRIPT_ONLY"),
  title: z.string().min(1),
  hookFirst3Seconds: z.string().min(1),
  storyboard: z
    .array(
      z.object({
        sceneNumber: z.number().int().min(1),
        durationSec: z.number().int().min(1),
        visualShot: z.string().min(1),
        dialogue: z.string().min(1),
        onScreenText: z.string().default(""),
      }),
    )
    .min(1)
    .max(20),
  caption: z.string().min(1),
  hashtags: z.array(z.string()).max(20),
  cta: z.string().min(1),
  audioDirection: z.string().max(400).nullish(),
  retentionHooks: z.array(z.string()).max(6).nullish(),
  pinnedCommentCta: z.string().max(400).nullish(),
});

export const crmGuidanceInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  customerMessage: z.string().trim().max(4000).optional(),
});

export const crmGuidanceOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  leadScore: z.number().int().min(0).max(100),
  qualificationTier: z.enum(["HOT", "WARM", "COLD", "UNQUALIFIED"]),
  identifiedNeeds: z.array(z.string()).max(10),
  suggestedReply: z.string().min(1),
  objectionHandlers: z.array(z.string()).max(8).default([]),
  nextSteps: z.array(z.string().min(1)).min(1).max(8),
  requiresHumanHandoff: z.boolean(),
  handoffReason: z.string().nullish(),
  sentiment: z.enum(["positive", "neutral", "frustrated", "churn_risk"]).nullish(),
  ticketPriority: z.enum(["P1", "P2", "P3", "P4"]).nullish(),
  slaTarget: z.string().max(80).nullish(),
  bantSummary: z.string().max(400).nullish(),
});

export const contentCritiqueInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  draftContent: z.string().trim().max(20000).optional(),
});

export const contentCritiqueOutputSchema = z
  .object({
    decisionSummary: z.string().min(1).max(1000),
    totalScore: z.number().int().min(0).max(100),
    verdict: z.enum(["PASS", "REVISE", "BLOCKED"]),
    hasCriticalViolation: z.boolean().default(false),
    strengths: z.array(z.string()).max(12),
    issues: z.array(
      z.object({
        severity: z.enum(["critical", "high", "medium", "low"]),
        description: z.string().min(1),
        suggestion: z.string().min(1),
      }),
    ),
  })
  .superRefine((data, ctx) => {
    const hasSevereIssue = data.issues.some(
      (i) => i.severity === "critical" || i.severity === "high",
    );
    if (data.hasCriticalViolation && data.verdict !== "BLOCKED") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verdict"],
        message: "Vi phạm nghiêm trọng (hasCriticalViolation=true) bắt buộc phán quyết BLOCKED.",
      });
    }
    if (data.verdict === "PASS" && (data.totalScore < 85 || hasSevereIssue)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verdict"],
        message: "Không được đánh dấu PASS khi tổng điểm < 85 hoặc còn lỗi critical/high.",
      });
    }
  });

export const analyticsReportInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  period: z.enum(["daily", "weekly", "monthly"]).default("daily"),
});

export const analyticsReportOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  period: z.string().min(1),
  keyFindings: z.array(z.string().min(1)).min(1).max(12),
  rootCauses: z.array(z.string()).max(10).default([]),
  growthExperiments: z
    .array(
      z.object({
        hypothesis: z.string().min(1),
        metricToTrack: z.string().min(1),
        nextAction: z.string().min(1),
        iceScore: z.number().int().min(1).max(30).nullish(),
        ownerAgentSlug: z.string().max(60).nullish(),
      }),
    )
    .max(8)
    .default([]),
  dataGaps: z.array(z.string()).max(8).nullish(),
  nextCyclePriorities: z.array(z.string().min(1)).min(1).max(8),
});

export const visualBriefInputSchema = z.object({
  prompt: z.string().trim().min(3).max(20000),
  context: z.string().trim().max(12000).optional(),
  language: z.enum(["vi", "en"]).default("vi"),
  aspectRatio: z.string().trim().max(20).optional(),
  channel: z.string().trim().max(40).optional(),
});

export const visualBriefOutputSchema = z.object({
  decisionSummary: z.string().min(1).max(1000),
  summary: z.string().min(1).max(4000),
  keyPoints: z.array(z.string().min(1)).min(1).max(12),
  visualSpec: z.object({
    aspectRatio: z.string().min(2).max(20),
    colorPaletteHex: z.array(z.string().min(4).max(20)).min(2).max(6),
    layoutComposition: z.string().min(5).max(600),
    focalPoint: z.string().min(3).max(400),
    onImageText: z.string().max(140).default(""),
    imageGenPromptEn: z.string().min(20).max(1500),
    negativePrompt: z.string().max(400).default("text, watermark, blurry, distorted anatomy, low quality"),
  }),
  recommendedActions: z
    .array(
      z.object({
        priority: z.enum(["high", "medium", "low"]),
        action: z.string().min(1),
        expectedOutcome: z.string().min(1),
      }),
    )
    .min(1)
    .max(8),
  confidence: z.number().min(0).max(1),
});

export interface AgentSchemaBundle {
  key: AgentSchemaKey;
  label: string;
  description: string;
  inputSchema: z.ZodTypeAny;
  outputSchema: z.ZodTypeAny;
  outputJsonContract: string;
}

export const AGENT_SCHEMA_REGISTRY: Record<AgentSchemaKey, AgentSchemaBundle> = {
  general_marketing_v1: {
    key: "general_marketing_v1",
    label: "Chiến lược & Điều phối Marketing (v1)",
    description: "Phân tích mục tiêu, điểm chính và kế hoạch hành động ưu tiên.",
    inputSchema: generalMarketingInputSchema,
    outputSchema: generalMarketingOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      summary: "string",
      keyPoints: ["string"],
      recommendedActions: [
        { priority: "high | medium | low", action: "string", expectedOutcome: "string" },
      ],
      delegatedSpecialists: [
        { slug: "string", taskPrompt: "string", reason: "string" },
      ],
      confidence: 0.85,
    }),
  },
  research_report_v1: {
    key: "research_report_v1",
    label: "Nghiên cứu Thị trường & Xu hướng (v1)",
    description: "Phát hiện nhu cầu khách hàng, đối thủ, xu hướng có nguồn & giới hạn.",
    inputSchema: researchReportInputSchema,
    outputSchema: researchReportOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      topic: "string",
      insights: [{ finding: "string", evidence: "string", brandRelevanceScore: 85 }],
      unmetNeeds: ["string"],
      sources: [{ title: "string", reference: "string", verified: false }],
      limitations: ["string"],
    }),
  },
  idea_batch_v1: {
    key: "idea_batch_v1",
    label: "Sáng tạo & Chấm điểm Ý tưởng (v1)",
    description: "Danh sách ý tưởng chống trùng lặp kèm Hook, CTA, kênh và điểm số.",
    inputSchema: ideaBatchInputSchema,
    outputSchema: ideaBatchOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      ideas: [
        {
          title: "string",
          channel: "facebook | tiktok | website | multi_channel",
          targetPersona: "string",
          hook: "string",
          cta: "string",
          score: 88,
          rationale: "string",
        },
      ],
      topSelectedTitles: ["string"],
      deduplicationNote: "string",
    }),
  },
  content_draft_v1: {
    key: "content_draft_v1",
    label: "Bản nháp Nội dung Đa kênh (v1)",
    description: "Tiêu đề, Hook, nội dung chính, CTA và hashtag theo giọng văn thương hiệu.",
    inputSchema: contentDraftInputSchema,
    outputSchema: contentDraftOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      title: "string",
      channel: "facebook | tiktok | website | landing_page",
      hook: "string",
      body: "string",
      cta: "string",
      hashtags: ["#tag"],
      assumptions: ["string"],
      metaTitle: "string (tùy chọn cho kênh website, 50-65 ký tự)",
      metaDescription: "string (tùy chọn cho kênh website, 130-160 ký tự)",
      focusKeyword: "string (tùy chọn cho kênh website)",
      slug: "string (tùy chọn cho kênh website, không dấu nối bằng -)",
      targetCollection: "string (tùy chọn nếu đề xuất thêm/cập nhật bảng CMS công khai như courses, products, banners...)",
      cmsAction: "create | update (tùy chọn cho bảng CMS)",
      cmsPatch: {
        "...": "object JSON chứa đúng các cột của bảng đích khi tạo/sửa bảng dữ liệu CMS (bỏ qua nếu là bài blog thường)",
      },
    }),
  },
  seo_brief_v1: {
    key: "seo_brief_v1",
    label: "Kế hoạch & Content Brief SEO (v1)",
    description: "Từ khóa, Search Intent, Topic Cluster, Meta, Slug, Heading & Internal Link.",
    inputSchema: seoBriefInputSchema,
    outputSchema: seoBriefOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      primaryKeyword: "string",
      searchIntent: "informational | commercial | transactional | navigational",
      secondaryKeywords: ["string"],
      topicCluster: "string",
      metaTitle: "string",
      metaDescription: "string",
      slug: "string",
      headingStructure: ["H1: ...", "H2: ..."],
      internalLinkSuggestions: ["string"],
      technicalRecommendations: ["string"],
    }),
  },
  video_script_v1: {
    key: "video_script_v1",
    label: "Kịch bản & Storyboard Video TikTok (v1)",
    description: "Kịch bản, hook 3s, storyboard, shot list, caption (tách biệt với video đã dựng).",
    inputSchema: videoScriptInputSchema,
    outputSchema: videoScriptOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      assetStatus: "SCRIPT_ONLY",
      title: "string",
      hookFirst3Seconds: "string",
      storyboard: [
        {
          sceneNumber: 1,
          durationSec: 5,
          visualShot: "string",
          dialogue: "string",
          onScreenText: "string",
        },
      ],
      caption: "string",
      hashtags: ["#tag"],
      cta: "string",
    }),
  },
  crm_guidance_v1: {
    key: "crm_guidance_v1",
    label: "Phân loại Lead, Tư vấn & CSKH (v1)",
    description: "Chấm điểm lead, gợi ý phản hồi, xử lý từ chối và điều kiện chuyển giao con người.",
    inputSchema: crmGuidanceInputSchema,
    outputSchema: crmGuidanceOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      leadScore: 78,
      qualificationTier: "HOT | WARM | COLD | UNQUALIFIED",
      identifiedNeeds: ["string"],
      suggestedReply: "string",
      objectionHandlers: ["string"],
      nextSteps: ["string"],
      requiresHumanHandoff: false,
      handoffReason: "string",
    }),
  },
  content_critique_v1: {
    key: "content_critique_v1",
    label: "Phản biện & Kiểm định Chất lượng QA (v1)",
    description: "Chấm điểm 0-100, phán quyết PASS/REVISE/BLOCKED và danh sách lỗi cần sửa.",
    inputSchema: contentCritiqueInputSchema,
    outputSchema: contentCritiqueOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      totalScore: 85,
      verdict: "PASS | REVISE | BLOCKED",
      hasCriticalViolation: false,
      strengths: ["string"],
      issues: [
        { severity: "critical | high | medium | low", description: "string", suggestion: "string" },
      ],
    }),
  },
  analytics_report_v1: {
    key: "analytics_report_v1",
    label: "Báo cáo Dữ liệu & Tối ưu Tăng trưởng (v1)",
    description: "Phân tích hiệu quả kênh, nguyên nhân gốc và đề xuất thử nghiệm tăng trưởng.",
    inputSchema: analyticsReportInputSchema,
    outputSchema: analyticsReportOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      period: "daily | weekly | monthly",
      keyFindings: ["string"],
      rootCauses: ["string"],
      growthExperiments: [
        { hypothesis: "string", metricToTrack: "string", nextAction: "string" },
      ],
      nextCyclePriorities: ["string"],
    }),
  },
  visual_brief_v1: {
    key: "visual_brief_v1",
    label: "Thiết kế Hình ảnh, Bố cục & Prompt AI (v1)",
    description: "Bắt buộc trả đủ bảng màu HEX, bố cục, điểm nhấn, chữ trên ảnh và Prompt tiếng Anh chuẩn tạo ảnh.",
    inputSchema: visualBriefInputSchema,
    outputSchema: visualBriefOutputSchema,
    outputJsonContract: JSON.stringify({
      decisionSummary: "string",
      summary: "string",
      keyPoints: ["string"],
      visualSpec: {
        aspectRatio: "16:9 | 1:1 | 4:5 | 9:16 | 2:3",
        colorPaletteHex: ["#0F172A", "#38BDF8", "#F59E0B"],
        layoutComposition: "Mô tả bố cục 1/3, khoảng thở, vị trí chữ safe-zone",
        focalPoint: "Điểm nhấn thị giác trung tâm",
        onImageText: "Tối đa 5-7 từ hoặc chuỗi rỗng nếu ảnh thuần",
        imageGenPromptEn: "Detailed photorealistic English prompt for Gemini/Imagen (no text, no watermark)",
        negativePrompt: "text, letters, watermark, blurry, low quality",
      },
      recommendedActions: [
        { priority: "high | medium | low", action: "string", expectedOutcome: "string" },
      ],
      confidence: 0.9,
    }),
  },
};

export function getAgentSchemaBundle(key: string): AgentSchemaBundle {
  return (
    AGENT_SCHEMA_REGISTRY[key as AgentSchemaKey] ??
    AGENT_SCHEMA_REGISTRY.general_marketing_v1
  );
}
