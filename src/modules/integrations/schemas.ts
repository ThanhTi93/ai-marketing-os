import { z } from "zod";

export const integrationPlatformSchema = z.enum([
  "facebook",
  "tiktok",
  "website_cms",
  "ga4",
  "gsc",
]);

export const integrationModeSchema = z.enum(["mock_sandbox", "live"]);

export const credentialsInputSchema = z.object({
  accessToken: z.string().trim().min(6).max(4000).optional(),
  refreshToken: z.string().trim().min(6).max(4000).optional(),
  username: z.string().trim().min(1).max(200).optional(),
  appPassword: z.string().trim().min(4).max(500).optional(),
});

const httpsUrlSchema = z
  .string()
  .trim()
  .url("URL không hợp lệ.")
  .max(400)
  .refine(
    (val) => /^https:\/\//i.test(val),
    "URL kết nối bắt buộc sử dụng giao thức HTTPS.",
  );

export const createIntegrationSchema = z
  .object({
    platform: integrationPlatformSchema,
    displayName: z
      .string()
      .trim()
      .min(2, "Tên hiển thị tối thiểu 2 ký tự.")
      .max(120),
    accountIdentifier: z
      .string()
      .trim()
      .min(2, "ID tài khoản / Page ID / Property ID tối thiểu 2 ký tự.")
      .max(200)
      .refine(
        (val) =>
          val !== "." &&
          val !== ".." &&
          !val.includes("/../") &&
          !val.startsWith("../") &&
          !val.endsWith("/.."),
        "ID tài khoản không được chứa chuỗi điều hướng đường dẫn '..'.",
      ),
    endpointUrl: httpsUrlSchema.nullable().optional(),
    mode: integrationModeSchema.default("mock_sandbox"),
    credentials: credentialsInputSchema.optional(),
    scopes: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    tokenExpiresAt: z.string().datetime().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.platform === "facebook" &&
      !/^[A-Za-z0-9._-]{2,200}$/.test(data.accountIdentifier)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["accountIdentifier"],
        message: "Facebook Page ID chỉ được chứa chữ, số, '.', '_' hoặc '-'.",
      });
    }
  });

export const updateIntegrationSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  endpointUrl: httpsUrlSchema.nullable().optional(),
  mode: integrationModeSchema.optional(),
  status: z.enum(["active", "paused", "disconnected"]).optional(),
  credentials: credentialsInputSchema.optional(),
  scopes: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  tokenExpiresAt: z.string().datetime().nullable().optional(),
});

export const createPublishingJobSchema = z.object({
  contentItemId: z.string().trim().min(1),
  integrationId: z.string().trim().min(1),
  calendarEntryId: z.string().trim().min(1).nullable().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._:-]{8,128}$/)
    .optional(),
  mediaUrl: httpsUrlSchema.nullable().optional(),
  confirmLivePublish: z.boolean().default(false),
});

export const retryPublishingJobSchema = z.object({
  confirmLivePublish: z.boolean().default(false),
  mediaUrl: httpsUrlSchema.nullable().optional(),
  action: z.enum(["retry", "recover_stale"]).default("retry"),
});

export type CreateIntegrationInput = z.infer<typeof createIntegrationSchema>;
export type UpdateIntegrationInput = z.infer<typeof updateIntegrationSchema>;
export type CreatePublishingJobInput = z.infer<typeof createPublishingJobSchema>;
export type RetryPublishingJobInput = z.infer<typeof retryPublishingJobSchema>;
