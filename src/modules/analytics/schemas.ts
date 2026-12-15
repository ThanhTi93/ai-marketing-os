import { z } from "zod";

export const METRIC_CHANNELS = [
  "facebook",
  "tiktok",
  "website",
  "email",
  "all",
] as const;
export type MetricChannel = (typeof METRIC_CHANNELS)[number];

export const METRIC_SOURCES = [
  "manual",
  "ga4",
  "gsc",
  "platform_sync",
] as const;
export type MetricSource = (typeof METRIC_SOURCES)[number];

export const REPORT_PERIODS = ["daily", "weekly", "monthly"] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export const EXPERIMENT_STATUSES = [
  "proposed",
  "running",
  "won",
  "inconclusive",
  "stopped",
] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];

export const upsertDailyMetricSchema = z.object({
  metricDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải đúng định dạng YYYY-MM-DD."),
  channel: z.enum(METRIC_CHANNELS),
  impressions: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  clicks: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  engagements: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  leadsCount: z.coerce.number().int().min(0).max(10_000_000).default(0),
  conversionsCount: z.coerce.number().int().min(0).max(10_000_000).default(0),
  revenueVnd: z.coerce.number().int().min(0).max(1_000_000_000_000).default(0),
  adSpendVnd: z.coerce.number().int().min(0).max(1_000_000_000_000).default(0),
  source: z.enum(METRIC_SOURCES).default("manual"),
  notes: z.string().trim().max(500).optional(),
});

export type UpsertDailyMetricInput = z.infer<typeof upsertDailyMetricSchema>;

export const generateReportSchema = z.object({
  period: z.enum(REPORT_PERIODS).default("daily"),
  agentSlug: z
    .enum(["data-analyst", "growth-optimizer"])
    .default("growth-optimizer"),
  useAi: z.boolean().default(true),
  focusArea: z.string().trim().max(500).optional(),
  autoCreateExperiments: z.boolean().default(true),
});

export type GenerateReportInput = z.infer<typeof generateReportSchema>;

export const createExperimentSchema = z.object({
  title: z.string().trim().min(3, "Tiêu đề tối thiểu 3 ký tự.").max(200),
  channel: z.string().trim().min(2).max(60).default("multi_channel"),
  hypothesis: z.string().trim().min(5, "Giả thuyết tối thiểu 5 ký tự.").max(1000),
  metricToTrack: z.string().trim().min(2).max(200),
  nextAction: z.string().trim().min(3).max(500),
  baselineValue: z.coerce.number().optional().nullable(),
});

export type CreateExperimentInput = z.infer<typeof createExperimentSchema>;

export const updateExperimentSchema = z.object({
  status: z.enum(EXPERIMENT_STATUSES).optional(),
  baselineValue: z.coerce.number().optional().nullable(),
  resultValue: z.coerce.number().optional().nullable(),
  outcomeSummary: z.string().trim().max(1000).optional().nullable(),
  nextAction: z.string().trim().min(3).max(500).optional(),
});

export type UpdateExperimentInput = z.infer<typeof updateExperimentSchema>;

export const runDailyCycleSchema = z.object({
  focusTopic: z.string().trim().max(300).optional(),
  channel: z.enum(["facebook", "tiktok", "website"]).default("facebook"),
  desiredIdeasCount: z.coerce.number().int().min(3).max(10).default(5),
  refreshWebsiteUrl: z.boolean().default(true),
  generateGrowthReport: z.boolean().default(true),
});

export type RunDailyCycleInput = z.infer<typeof runDailyCycleSchema>;
