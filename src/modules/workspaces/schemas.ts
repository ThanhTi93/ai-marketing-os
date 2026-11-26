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
    .min(2, "Tên workspace phải có ít nhất 2 ký tự.")
    .max(80, "Tên workspace tối đa 80 ký tự."),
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
export type CreateServiceAccountInput = z.infer<typeof createServiceAccountSchema>;
