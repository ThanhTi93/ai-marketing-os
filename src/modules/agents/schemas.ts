import { z } from "zod";
import { AGENT_SCHEMA_KEYS } from "@/config/agent-schemas";
import { ALLOWED_AGENT_PERMISSIONS } from "@/config/permissions";

const allowedAgentPermSet = new Set<string>(ALLOWED_AGENT_PERMISSIONS);

export const aiProviderNameSchema = z.enum([
  "openai",
  "gemini",
  "anthropic",
  "mock",
]);

export const upsertAIProviderSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  provider: aiProviderNameSchema,
  displayName: z.string().trim().min(2).max(80),
  apiKey: z.string().trim().min(8).max(512).optional(),
  baseUrl: z.string().trim().url().max(300).nullable().optional(),
  defaultModel: z.string().trim().min(2).max(120),
  status: z.enum(["active", "disabled"]).default("active"),
});

export const createAgentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên Agent phải có ít nhất 2 ký tự.")
    .max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug chỉ chứa chữ thường, số và dấu gạch ngang.")
    .min(2)
    .max(60)
    .optional(),
  description: z.string().trim().max(500).default(""),
  department: z.string().trim().min(2).max(60).default("Strategy"),
  role: z.string().trim().min(2).max(80).default("Marketing Specialist"),
  objective: z.string().trim().max(500).default(""),
  responsibilities: z.array(z.string().trim().min(1)).max(20).default([]),
  systemPrompt: z
    .string()
    .trim()
    .min(20, "System Prompt phải có ít nhất 20 ký tự.")
    .max(20_000),
  modelProvider: aiProviderNameSchema.default("mock"),
  modelName: z.string().trim().min(2).max(120).default("mock-marketing-v1"),
  modelParams: z
    .object({
      temperature: z.number().min(0).max(2).optional(),
      maxOutputTokens: z.number().int().min(128).max(16_000).optional(),
      topP: z.number().min(0).max(1).optional(),
    })
    .default({ temperature: 0.4, maxOutputTokens: 2048 }),
  inputSchemaKey: z.enum(AGENT_SCHEMA_KEYS).default("general_marketing_v1"),
  outputSchemaKey: z.enum(AGENT_SCHEMA_KEYS).default("general_marketing_v1"),
  knowledgeSourceIds: z.array(z.string().trim().min(1)).max(20).default([]),
  allowedTools: z.array(z.string().trim().min(1)).max(20).default([]),
  permissions: z
    .array(z.string().trim().min(1))
    .max(20)
    .default(["agents:execute", "workspace:read", "knowledge:read"])
    .refine(
      (perms) => perms.every((p) => allowedAgentPermSet.has(p)),
      "Chứa quyền không được phép cấp cho AI Agent (tuyệt đối cấm '*' hoặc quyền quản trị nhạy cảm).",
    ),
  maxExecutionTimeMs: z.number().int().min(1000).max(120_000).default(30_000),
  maxTokenBudget: z.number().int().min(100).max(200_000).default(8_000),
  maxCostBudgetUsd: z.number().min(0).max(10).default(0.25),
});

export const updateAgentSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  department: z.string().trim().min(2).max(60).optional(),
  role: z.string().trim().min(2).max(80).optional(),
  objective: z.string().trim().max(500).optional(),
  modelProvider: aiProviderNameSchema.optional(),
  modelName: z.string().trim().min(2).max(120).optional(),
  modelParams: z
    .object({
      temperature: z.number().min(0).max(2).optional(),
      maxOutputTokens: z.number().int().min(128).max(16_000).optional(),
      topP: z.number().min(0).max(1).optional(),
    })
    .optional(),
  inputSchemaKey: z.enum(AGENT_SCHEMA_KEYS).optional(),
  outputSchemaKey: z.enum(AGENT_SCHEMA_KEYS).optional(),
  knowledgeSourceIds: z.array(z.string().trim().min(1)).max(20).optional(),
  allowedTools: z.array(z.string().trim().min(1)).max(20).optional(),
  permissions: z
    .array(z.string().trim().min(1))
    .max(20)
    .refine(
      (perms) => perms.every((p) => allowedAgentPermSet.has(p)),
      "Chứa quyền không được phép cấp cho AI Agent.",
    )
    .optional(),
  maxExecutionTimeMs: z.number().int().min(1000).max(120_000).optional(),
  maxTokenBudget: z.number().int().min(100).max(200_000).optional(),
  maxCostBudgetUsd: z.number().min(0).max(10).optional(),
  status: z.enum(["active", "paused", "sleeping", "archived"]).optional(),
});

export const createAgentPromptSchema = z.object({
  systemPrompt: z
    .string()
    .trim()
    .min(20, "System Prompt phải có ít nhất 20 ký tự.")
    .max(20_000),
  changelog: z.string().trim().max(300).default(""),
  activate: z.boolean().default(true),
});

export const executeAgentSchema = z.object({
  input: z.record(z.unknown()),
  context: z.string().trim().max(12_000).optional(),
  promptVersion: z.number().int().min(1).optional(),
  overrideProvider: aiProviderNameSchema.optional(),
  overrideModelName: z.string().trim().min(2).max(120).optional(),
});

export const evaluateExecutionSchema = z.object({
  score: z.number().int().min(0).max(100),
  verdict: z.enum(["PASS", "REVISE", "BLOCKED"]),
  feedback: z.string().trim().max(2000).default(""),
});

export type UpsertAIProviderInput = z.infer<typeof upsertAIProviderSchema>;
export type CreateAgentInput = z.infer<typeof createAgentSchema>;
export type UpdateAgentInput = z.infer<typeof updateAgentSchema>;
export type CreateAgentPromptInput = z.infer<typeof createAgentPromptSchema>;
export type ExecuteAgentInput = z.infer<typeof executeAgentSchema>;
export type EvaluateExecutionInput = z.infer<typeof evaluateExecutionSchema>;
