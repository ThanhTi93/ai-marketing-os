import { z } from "zod";
import { ALLOWED_SERVICE_SCOPES, type Permission } from "@/config/permissions";
import { isValidIanaTimeZone } from "@/lib/utils";

const ianaTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidIanaTimeZone, "Múi giờ IANA không hợp lệ (ví dụ: Asia/Ho_Chi_Minh).");

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên doanh nghiệp phải có ít nhất 2 ký tự.")
    .max(80, "Tên doanh nghiệp tối đa 80 ký tự."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug chỉ chứa chữ thường, số và dấu gạch ngang.",
    )
    .min(2)
    .max(60)
    .optional(),
  timezone: ianaTimezoneSchema.default("Asia/Ho_Chi_Minh"),
  locale: z.enum(["vi"]).default("vi"),
  industry: z.string().trim().max(120).optional(),
  websiteUrl: z.string().trim().max(300).optional(),
  aiProvider: z
    .object({
      provider: z.enum(["gemini", "openai", "anthropic"]),
      apiKey: z.string().trim().min(8, "API Key quá ngắn.").max(300),
      defaultModel: z.string().trim().min(2).max(120).optional(),
    })
    .optional(),
});

export const updateWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên workspace phải có ít nhất 2 ký tự.")
    .max(80, "Tên workspace tối đa 80 ký tự.")
    .optional(),
  timezone: ianaTimezoneSchema.optional(),
  locale: z.enum(["vi"]).optional(),
});

export const addWorkspaceMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không hợp lệ."),
  roleSlug: z.enum(["owner", "admin", "editor", "reviewer", "viewer"]),
});

export const provisionWorkspaceMemberSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Họ tên phải có ít nhất 2 ký tự.")
    .max(80, "Họ tên tối đa 80 ký tự."),
  email: z.string().trim().toLowerCase().email("Email không hợp lệ."),
  password: z
    .string()
    .min(8, "Mật khẩu tối thiểu 8 ký tự.")
    .max(128, "Mật khẩu tối đa 128 ký tự."),
  roleSlug: z.enum(["admin", "editor", "reviewer", "viewer"]),
});

export const updateMemberRoleSchema = z.object({
  roleSlug: z.enum(["owner", "admin", "editor", "reviewer", "viewer"]),
});

export const createInviteLinkSchema = z.object({
  roleSlug: z.enum(["admin", "editor", "reviewer", "viewer"]),
  expiresInHours: z.number().int().min(1).max(168).default(72),
});

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(10, "Mã mời không hợp lệ.").max(2000),
});

const allowedScopeSet = new Set<string>(ALLOWED_SERVICE_SCOPES);

export const createServiceAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên Service Account phải có ít nhất 2 ký tự.")
    .max(80, "Tên Service Account tối đa 80 ký tự."),
  description: z.string().trim().max(300).default(""),
  scopes: z
    .array(z.string())
    .min(1, "Phải chọn ít nhất 1 quyền (scope) cho Service Account.")
    .refine(
      (scopes) => scopes.every((s) => allowedScopeSet.has(s)),
      "Chứa scope không hợp lệ hoặc không được phép cấp cho Service Account.",
    ) as z.ZodType<Permission[]>,
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
export type AddWorkspaceMemberInput = z.infer<typeof addWorkspaceMemberSchema>;
export type ProvisionWorkspaceMemberInput = z.infer<
  typeof provisionWorkspaceMemberSchema
>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
export type CreateInviteLinkInput = z.infer<typeof createInviteLinkSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type CreateServiceAccountInput = z.infer<typeof createServiceAccountSchema>;
