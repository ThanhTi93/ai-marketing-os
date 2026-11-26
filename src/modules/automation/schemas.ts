import { z } from "zod";
import { isValidIanaTimeZone } from "@/lib/utils";

export const workflowStepLogSchema = z.object({
  step: z.string().trim().min(1).max(120),
  status: z.enum(["started", "completed", "failed", "skipped"]),
  message: z.string().trim().max(1000).default(""),
  startedAt: z.string().datetime().optional(),
  completedAt: z.string().datetime().optional(),
  durationMs: z.number().int().min(0).max(3_600_000).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const updateWorkflowDefinitionSchema = z.object({
  isEnabled: z.boolean().optional(),
  scheduleCron: z.string().trim().max(100).optional(),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(isValidIanaTimeZone, "Múi giờ IANA không hợp lệ.")
    .optional(),
  n8nWorkflowId: z.string().trim().max(120).nullable().optional(),
  n8nWebhookUrl: z
    .string()
    .trim()
    .url("URL webhook n8n không hợp lệ.")
    .max(400)
    .refine(
      (val) => /^https:\/\//i.test(val),
      "URL webhook n8n chỉ chấp nhận giao thức HTTPS để bảo mật.",
    )
    .nullable()
    .optional(),
  maxRetries: z.number().int().min(0).max(10).optional(),
  rotateWebhookSecret: z.boolean().optional(),
});

export const createWorkflowRunSchema = z.object({
  workflowSlug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/, "Slug workflow chỉ gồm chữ thường, số và dấu gạch ngang."),
  workflowDefinitionId: z.string().trim().min(1).nullable().optional(),
  triggerSource: z
    .enum(["n8n_cron", "n8n_webhook", "manual_ui", "api"])
    .default("api"),
  externalExecutionId: z.string().trim().max(120).nullable().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._:-]{8,128}$/)
    .nullable()
    .optional(),
  currentStep: z.string().trim().max(120).default("init"),
  stepLogs: z.array(workflowStepLogSchema).max(50).default([]),
  summary: z.record(z.string(), z.unknown()).default({}),
});

export const updateWorkflowRunSchema = z.object({
  status: z
    .enum([
      "queued",
      "running",
      "completed",
      "failed",
      "cancelled",
      "needs_manual_review",
    ])
    .optional(),
  currentStep: z.string().trim().max(120).optional(),
  appendStepLog: workflowStepLogSchema.optional(),
  summary: z.record(z.string(), z.unknown()).optional(),
  errorMessage: z.string().trim().max(2000).nullable().optional(),
});

export const inboundN8nWebhookSchema = z.object({
  event: z.enum([
    "workflow.started",
    "workflow.step_completed",
    "workflow.completed",
    "workflow.failed",
    "workflow.ping",
  ]),
  workflowSlug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
  workflowRunId: z.string().trim().min(1).optional(),
  externalExecutionId: z.string().trim().max(120).optional(),
  step: z.string().trim().max(120).optional(),
  message: z.string().trim().max(1500).optional(),
  durationMs: z.number().int().min(0).max(3_600_000).optional(),
  summary: z.record(z.string(), z.unknown()).optional(),
  errorMessage: z.string().trim().max(2000).optional(),
});

export type UpdateWorkflowDefinitionInput = z.infer<
  typeof updateWorkflowDefinitionSchema
>;
export type CreateWorkflowRunInput = z.infer<typeof createWorkflowRunSchema>;
export type UpdateWorkflowRunInput = z.infer<typeof updateWorkflowRunSchema>;
export type InboundN8nWebhookInput = z.infer<typeof inboundN8nWebhookSchema>;
