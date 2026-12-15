import { z } from "zod";

export const KB_CATEGORIES = [
  "company",
  "products",
  "brand_voice",
  "faq",
  "policies",
  "campaigns",
  "internal",
] as const;

export const DOC_SOURCE_TYPES = [
  "manual",
  "faq",
  "policy",
  "published_content",
  "campaign_history",
  "website_import",
  "web_learning",
  "agent_learning",
] as const;

export const KNOWLEDGE_SCOPES = ["global", "department", "agent"] as const;
export const KNOWLEDGE_TRUST_TIERS = [
  "official",
  "curated",
  "web_unverified",
] as const;

export const upsertBrandSchema = z.object({
  name: z.string().trim().min(2, "Tên thương hiệu tối thiểu 2 ký tự.").max(120),
  tagline: z.string().trim().max(240).default(""),
  industry: z.string().trim().max(120).default(""),
  websiteUrl: z.string().trim().url("Website URL không hợp lệ.").max(300).nullable().optional(),
  description: z.string().trim().max(4000).default(""),
  usp: z.string().trim().max(2000).default(""),
  brandVoice: z.string().trim().max(2000).default(""),
  brandGuidelines: z
    .object({
      tone: z.string().trim().max(300).default("Chuyên nghiệp, thực tế, dễ hiểu"),
      vocabularyDo: z.array(z.string().trim().min(1)).max(30).default([]),
      vocabularyDont: z.array(z.string().trim().min(1)).max(30).default([]),
      writingRules: z.array(z.string().trim().min(1)).max(20).default([]),
      complianceNotes: z.string().trim().max(2000).default(""),
    })
    .default({
      tone: "Chuyên nghiệp, thực tế, dễ hiểu",
      vocabularyDo: [],
      vocabularyDont: [],
      writingRules: [],
      complianceNotes: "",
    }),
  salesPolicy: z.string().trim().max(4000).default(""),
  customerCarePolicy: z.string().trim().max(4000).default(""),
});

export const createOfferingSchema = z.object({
  type: z.enum(["product", "service"]).default("service"),
  name: z.string().trim().min(2, "Tên sản phẩm/dịch vụ tối thiểu 2 ký tự.").max(140),
  sku: z.string().trim().max(60).default(""),
  summary: z.string().trim().max(2000).default(""),
  features: z.array(z.string().trim().min(1)).max(25).default([]),
  pricingTiers: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        priceVnd: z.number().min(0).nullable(),
        billingCycle: z.string().trim().max(60).default("một lần"),
        notes: z.string().trim().max(300).default(""),
      }),
    )
    .max(10)
    .default([]),
  targetAudience: z.string().trim().max(400).default(""),
  status: z.enum(["active", "draft", "archived"]).default("active"),
});

export const createPersonaSchema = z.object({
  name: z.string().trim().min(2, "Tên Persona tối thiểu 2 ký tự.").max(120),
  segment: z.string().trim().max(120).default(""),
  demographics: z.string().trim().max(500).default(""),
  painPoints: z.array(z.string().trim().min(1)).max(20).default([]),
  goals: z.array(z.string().trim().min(1)).max(20).default([]),
  objections: z.array(z.string().trim().min(1)).max(20).default([]),
  preferredChannels: z.array(z.string().trim().min(1)).max(15).default([]),
});

export const createCompetitorSchema = z.object({
  name: z.string().trim().min(2, "Tên đối thủ tối thiểu 2 ký tự.").max(120),
  websiteUrl: z.string().trim().url("URL không hợp lệ.").max(300).nullable().optional(),
  positioning: z.string().trim().max(600).default(""),
  strengths: z.array(z.string().trim().min(1)).max(15).default([]),
  weaknesses: z.array(z.string().trim().min(1)).max(15).default([]),
  pricingNotes: z.string().trim().max(600).default(""),
});

export const createKnowledgeBaseSchema = z.object({
  name: z.string().trim().min(2, "Tên Kho tri thức tối thiểu 2 ký tự.").max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug không hợp lệ.")
    .min(2)
    .max(60)
    .optional(),
  category: z.enum(KB_CATEGORIES).default("company"),
  description: z.string().trim().max(600).default(""),
});

export const createKnowledgeDocumentSchema = z.object({
  knowledgeBaseId: z.string().trim().min(1, "Phải chọn Kho tri thức."),
  title: z.string().trim().min(2, "Tiêu đề tối thiểu 2 ký tự.").max(200),
  sourceType: z.enum(DOC_SOURCE_TYPES).default("manual"),
  content: z
    .string()
    .trim()
    .min(20, "Nội dung tài liệu phải có ít nhất 20 ký tự.")
    .max(50_000),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  scope: z.enum(KNOWLEDGE_SCOPES).default("global"),
  targetDepartment: z.string().trim().max(80).nullable().optional(),
  targetAgentId: z.string().trim().max(80).nullable().optional(),
  trustTier: z.enum(KNOWLEDGE_TRUST_TIERS).default("official"),
  confidenceScore: z.number().int().min(0).max(100).default(90),
  sourceKey: z.string().trim().max(240).nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

export const updateKnowledgeDocumentSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  content: z.string().trim().min(20).max(50_000).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  status: z.enum(["active", "archived"]).optional(),
  scope: z.enum(KNOWLEDGE_SCOPES).optional(),
  targetDepartment: z.string().trim().max(80).nullable().optional(),
  targetAgentId: z.string().trim().max(80).nullable().optional(),
  trustTier: z.enum(KNOWLEDGE_TRUST_TIERS).optional(),
  confidenceScore: z.number().int().min(0).max(100).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

export const searchKnowledgeSchema = z.object({
  query: z.string().trim().min(2, "Từ khóa tìm kiếm tối thiểu 2 ký tự.").max(500),
  knowledgeBaseIds: z.array(z.string().min(1)).max(20).optional(),
  agentId: z.string().trim().min(1).optional(),
  department: z.string().trim().min(1).optional(),
  minConfidence: z.number().int().min(0).max(100).default(25),
  includeUnverifiedWeb: z.boolean().default(true),
  limit: z.number().int().min(1).max(20).default(5),
});

export type UpsertBrandInput = z.infer<typeof upsertBrandSchema>;
export type CreateOfferingInput = z.infer<typeof createOfferingSchema>;
export type CreatePersonaInput = z.infer<typeof createPersonaSchema>;
export type CreateCompetitorInput = z.infer<typeof createCompetitorSchema>;
export type CreateKnowledgeBaseInput = z.infer<typeof createKnowledgeBaseSchema>;
export type CreateKnowledgeDocumentInput = z.infer<
  typeof createKnowledgeDocumentSchema
>;
export type UpdateKnowledgeDocumentInput = z.infer<
  typeof updateKnowledgeDocumentSchema
>;
export type SearchKnowledgeInput = z.infer<typeof searchKnowledgeSchema>;
