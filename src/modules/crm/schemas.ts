import { z } from "zod";

export const LEAD_SOURCES = [
  "facebook",
  "tiktok",
  "website",
  "landing_page",
  "referral",
  "manual",
  "n8n_webhook",
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STAGES = [
  "new",
  "contacted",
  "qualified",
  "proposal",
  "negotiation",
  "won",
  "lost",
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const QUALIFICATION_TIERS = [
  "HOT",
  "WARM",
  "COLD",
  "UNQUALIFIED",
] as const;
export type QualificationTier = (typeof QUALIFICATION_TIERS)[number];

export const ACTIVITY_TYPES = [
  "note",
  "call",
  "email",
  "meeting",
  "ai_qualification",
  "ai_draft",
  "handoff",
  "stage_change",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const MANUAL_ACTIVITY_TYPES = ["note", "call", "email", "meeting"] as const;

export const CONVERSATION_CHANNELS = [
  "facebook_messenger",
  "zalo",
  "website_chat",
  "email",
  "phone",
  "manual",
] as const;
export type ConversationChannel = (typeof CONVERSATION_CHANNELS)[number];

export const CONVERSATION_STATUSES = [
  "open",
  "waiting_human",
  "resolved",
] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const DRAFT_APPROVAL_STATUSES = [
  "not_required",
  "pending_review",
  "approved_ready",
  "rejected",
  "logged_sent",
] as const;
export type DraftApprovalStatus = (typeof DRAFT_APPROVAL_STATUSES)[number];

export const CRM_ASSISTANT_SLUGS = ["sales-assistant", "customer-care"] as const;
export type CrmAssistantSlug = (typeof CRM_ASSISTANT_SLUGS)[number];

export const createLeadSchema = z.object({
  fullName: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự.").max(160),
  email: z
    .string()
    .trim()
    .email("Email không hợp lệ.")
    .max(200)
    .optional()
    .or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  company: z.string().trim().max(200).optional().or(z.literal("")),
  source: z.enum(LEAD_SOURCES).default("manual"),
  campaignId: z.string().trim().min(1).max(100).optional().nullable(),
  estimatedValueVnd: z.coerce
    .number()
    .int()
    .min(0)
    .max(100_000_000_000)
    .default(0),
  budgetRange: z.string().trim().max(120).optional().or(z.literal("")),
  needSummary: z.string().trim().max(2000).optional().or(z.literal("")),
  timeline: z.string().trim().max(120).optional().or(z.literal("")),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  allowDuplicate: z.boolean().default(false),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const updateLeadSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  email: z
    .string()
    .trim()
    .email("Email không hợp lệ.")
    .max(200)
    .optional()
    .nullable()
    .or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable().or(z.literal("")),
  company: z.string().trim().max(200).optional().nullable().or(z.literal("")),
  source: z.enum(LEAD_SOURCES).optional(),
  stage: z.enum(LEAD_STAGES).optional(),
  stageReason: z.string().trim().max(500).optional(),
  estimatedValueVnd: z.coerce
    .number()
    .int()
    .min(0)
    .max(100_000_000_000)
    .optional(),
  budgetRange: z.string().trim().max(120).optional().nullable().or(z.literal("")),
  needSummary: z.string().trim().max(2000).optional().nullable().or(z.literal("")),
  timeline: z.string().trim().max(120).optional().nullable().or(z.literal("")),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  assignedToUserId: z.string().trim().min(1).max(100).optional().nullable(),
  lostReason: z.string().trim().max(500).optional().nullable(),
  resolveHandoff: z.boolean().optional(),
  handoffNote: z.string().trim().max(500).optional(),
});

export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;

export const qualifyLeadSchema = z.object({
  useAi: z.boolean().default(true),
  additionalContext: z.string().trim().max(2000).optional(),
});

export type QualifyLeadInput = z.infer<typeof qualifyLeadSchema>;

export const createActivitySchema = z.object({
  activityType: z.enum(MANUAL_ACTIVITY_TYPES).default("note"),
  title: z.string().trim().min(2, "Tiêu đề tối thiểu 2 ký tự.").max(200),
  body: z.string().trim().max(4000).default(""),
});

export type CreateActivityInput = z.infer<typeof createActivitySchema>;

export const createConversationSchema = z.object({
  channel: z.enum(CONVERSATION_CHANNELS).default("manual"),
  subject: z.string().trim().min(2, "Chủ đề tối thiểu 2 ký tự.").max(200),
  initialCustomerMessage: z.string().trim().max(4000).optional(),
});

export type CreateConversationInput = z.infer<typeof createConversationSchema>;

export const suggestReplySchema = z.object({
  assistantSlug: z.enum(CRM_ASSISTANT_SLUGS).default("sales-assistant"),
  customerMessage: z.string().trim().max(4000).optional(),
  extraInstruction: z.string().trim().max(1000).optional(),
});

export type SuggestReplyInput = z.infer<typeof suggestReplySchema>;

export const conversationMessageActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add_customer_message"),
    body: z.string().trim().min(1, "Nội dung tin nhắn không được trống.").max(4000),
  }),
  z.object({
    action: z.literal("add_human_reply"),
    body: z.string().trim().min(1, "Nội dung phản hồi không được trống.").max(4000),
    markResolved: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("review_draft"),
    messageId: z.string().trim().min(1),
    decision: z.enum(["approve_ready", "mark_logged_sent", "reject"]),
    editedBody: z.string().trim().min(1).max(4000).optional(),
  }),
  z.object({
    action: z.literal("resolve_handoff"),
    note: z.string().trim().max(500).optional(),
  }),
]);

export type ConversationMessageActionInput = z.infer<
  typeof conversationMessageActionSchema
>;
