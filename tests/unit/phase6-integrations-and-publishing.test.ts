import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ConflictError, ValidationError } from "@/core/errors/app-error";
import { decryptSecret } from "@/core/security/encryption";
import { isPrivateIp } from "@/core/security/ssrf";
import { getPlatformAdapter } from "@/integrations/platforms/adapters";
import { scrubExactSecrets, scrubSensitiveString } from "@/lib/logger";
import type { IntegrationsRepository } from "@/modules/integrations/repository";
import { createIntegrationSchema } from "@/modules/integrations/schemas";
import { IntegrationsService } from "@/modules/integrations/service";
import {
  ALLOWED_CMS_COLLECTIONS,
  cmsMutationSchema,
  isAllowedCmsCollection,
} from "@/modules/integrations/website-cms-write";
import type { UserActor } from "@/types/auth";

const TEST_MASTER_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const USER_ACTOR: UserActor = {
  type: "user",
  userId: "user-1",
  email: "admin@aimarketingos.local",
  name: "Admin",
  ipAddress: "127.0.0.1",
};

describe("Phase 6 — Platform Integrations & Idempotent Publishing Queue", () => {
  beforeEach(() => {
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@localhost:5432/ai_marketing_os";
    process.env.BETTER_AUTH_SECRET =
      "test-secret-with-at-least-32-characters-123456";
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    process.env.ENCRYPTION_MASTER_KEY = TEST_MASTER_KEY;
    process.env.AI_DEFAULT_PROVIDER = "mock";
    vi.restoreAllMocks();
  });

  it("encrypts LIVE credentials with AES-256-GCM, masks hint safely, and marks unverified LIVE as degraded", async () => {
    let capturedCreate: Record<string, unknown> | null = null;
    const auditLogs: unknown[] = [];

    const mockRepo = {
      createIntegration: vi.fn(async (params: Record<string, unknown>) => {
        capturedCreate = params;
        return {
          id: "int-1",
          workspaceId: params.workspaceId,
          platform: params.platform,
          displayName: params.displayName,
          accountIdentifier: params.accountIdentifier,
          endpointUrl: params.endpointUrl,
          mode: params.mode,
          hasCredentials: Boolean(params.encryptedCredentials),
          credentialHint: params.credentialHint,
          scopes: params.scopes,
          status: "active",
          healthStatus: params.healthStatus,
          lastHealthCheckAt: null,
          lastHealthError: params.lastHealthError ?? null,
          tokenExpiresAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      }),
    } as unknown as IntegrationsRepository;

    const service = new IntegrationsService(
      mockRepo,
      getPlatformAdapter,
      vi.fn(async (entry) => {
        auditLogs.push(entry);
      }),
    );

    const secretToken = "EAAB_SUPER_SECRET_META_TOKEN_987654321";
    const created = await service.createIntegration(
      USER_ACTOR,
      "ws-1",
      {
        platform: "facebook",
        displayName: "Fanpage Chính",
        accountIdentifier: "109283746501",
        mode: "live",
        credentials: { accessToken: secretToken },
        scopes: ["pages_manage_posts"],
      },
      "corr-1",
    );

    expect(created.hasCredentials).toBe(true);
    // Only last 4 chars exposed when length >= 16 (never prefix + suffix)
    expect(created.credentialHint).toBe("••••4321");
    // Unverified LIVE integration starts as degraded until health check passes
    expect(created.healthStatus).toBe("degraded");
    expect(JSON.stringify(created)).not.toContain(secretToken);
    expect(JSON.stringify(auditLogs)).not.toContain(secretToken);

    expect(capturedCreate).not.toBeNull();
    const encrypted = String(
      (capturedCreate as unknown as { encryptedCredentials: string })
        .encryptedCredentials,
    );
    expect(encrypted).not.toContain(secretToken);
    const decrypted = JSON.parse(decryptSecret(encrypted, TEST_MASTER_KEY)) as {
      accessToken: string;
    };
    expect(decrypted.accessToken).toBe(secretToken);

    // Short token (< 16 chars) exposes ZERO characters in credentialHint
    const shortCreated = await service.createIntegration(
      USER_ACTOR,
      "ws-1",
      {
        platform: "facebook",
        displayName: "Short Token Page",
        accountIdentifier: "109283746502",
        mode: "live",
        credentials: { accessToken: "abcd1234" },
        scopes: [],
      },
      "corr-1b",
    );
    expect(shortCreated.credentialHint).toBe("••••");
  });

  it("rejects LIVE without creds, partial creds, wrong platform creds, SSRF endpoints, and path traversal IDs", async () => {
    const mockRepo = {
      createIntegration: vi.fn(),
    } as unknown as IntegrationsRepository;
    const service = new IntegrationsService(
      mockRepo,
      getPlatformAdapter,
      vi.fn(async () => {}),
    );

    await expect(
      service.createIntegration(
        USER_ACTOR,
        "ws-1",
        {
          platform: "facebook",
          displayName: "Fanpage No Token",
          accountIdentifier: "123456",
          mode: "live",
          scopes: [],
        },
        "corr-2",
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    // Username + appPassword rejected on non-CMS platforms
    await expect(
      service.createIntegration(
        USER_ACTOR,
        "ws-1",
        {
          platform: "facebook",
          displayName: "Wrong Cred Type",
          accountIdentifier: "123456",
          mode: "live",
          credentials: { username: "admin", appPassword: "secret" },
          scopes: [],
        },
        "corr-2b",
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    // Partial WP credentials rejected
    await expect(
      service.createIntegration(
        USER_ACTOR,
        "ws-1",
        {
          platform: "website_cms",
          displayName: "Partial WP Cred",
          accountIdentifier: "blog.example.com",
          endpointUrl: "https://blog.example.com/wp-json/wp/v2/posts",
          mode: "live",
          credentials: { username: "admin" },
          scopes: [],
        },
        "corr-2c",
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    // Private SSRF endpoint rejected
    await expect(
      service.createIntegration(
        USER_ACTOR,
        "ws-1",
        {
          platform: "website_cms",
          displayName: "Internal SSRF CMS",
          accountIdentifier: "internal.local",
          endpointUrl: "https://127.0.0.1/wp-json/wp/v2/posts",
          mode: "mock_sandbox",
          scopes: [],
        },
        "corr-3",
      ),
    ).rejects.toThrow();

    // Path traversal accountIdentifier rejected by schema (L1)
    expect(
      createIntegrationSchema.safeParse({
        platform: "facebook",
        displayName: "Traversal Test",
        accountIdentifier: "..",
        mode: "mock_sandbox",
      }).success,
    ).toBe(false);

    // Private IP check helper (C2)
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("169.254.169.254")).toBe(true);
    expect(isPrivateIp("10.0.0.5")).toBe(true);
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("93.184.216.34")).toBe(false);
  });

  it("blocks endpointUrl exfiltration AND blocks clearing endpointUrl to null on LIVE website_cms (H4)", async () => {
    const mockRepo = {
      findIntegrationWithSecret: vi.fn(async () => ({
        id: "int-cms",
        workspaceId: "ws-1",
        platform: "website_cms",
        displayName: "WordPress Blog",
        accountIdentifier: "blog.example.com",
        endpointUrl: "https://blog.example.com/wp-json/wp/v2/posts",
        mode: "live",
        encryptedCredentials: "encrypted-blob",
        credentialHint: "user (App Password)",
        scopes: [],
        status: "active",
        healthStatus: "healthy",
        lastHealthCheckAt: null,
        lastHealthError: null,
        tokenExpiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      updateIntegration: vi.fn(),
    } as unknown as IntegrationsRepository;

    const service = new IntegrationsService(
      mockRepo,
      getPlatformAdapter,
      vi.fn(async () => {}),
    );

    // Changing endpointUrl without new credentials rejected
    await expect(
      service.updateIntegration(
        USER_ACTOR,
        "ws-1",
        "int-cms",
        {
          endpointUrl: "https://attacker.example.org/collect",
        },
        "corr-4",
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    // Clearing endpointUrl to null on LIVE website_cms even with new credentials MUST fail (H4)
    await expect(
      service.updateIntegration(
        USER_ACTOR,
        "ws-1",
        "int-cms",
        {
          endpointUrl: null,
          credentials: { accessToken: "new_valid_cms_token_123456" },
        },
        "corr-4b",
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("handles decryption failure gracefully in checkIntegrationHealth instead of HTTP 500 (M2)", async () => {
    let savedPatch: Record<string, unknown> | null = null;

    const mockRepo = {
      findIntegrationWithSecret: vi.fn(async () => ({
        id: "int-corrupt",
        workspaceId: "ws-1",
        platform: "facebook",
        displayName: "Corrupt Token Page",
        accountIdentifier: "123456789",
        endpointUrl: null,
        mode: "live",
        encryptedCredentials: "not-valid-aes-gcm-ciphertext",
        credentialHint: "••••1234",
        scopes: [],
        status: "active",
        healthStatus: "healthy",
        lastHealthCheckAt: null,
        lastHealthError: null,
        tokenExpiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      updateIntegration: vi.fn(
        async (_ws: string, _id: string, patch: Record<string, unknown>) => {
          savedPatch = patch;
          return {
            id: "int-corrupt",
            healthStatus: patch.healthStatus,
            lastHealthError: patch.lastHealthError,
          };
        },
      ),
    } as unknown as IntegrationsRepository;

    const service = new IntegrationsService(
      mockRepo,
      getPlatformAdapter,
      vi.fn(async () => {}),
    );

    const result = await service.checkIntegrationHealth({
      actor: USER_ACTOR,
      workspaceId: "ws-1",
      integrationId: "int-corrupt",
      correlationId: "corr-m2",
    });

    expect(result.health.healthStatus).toBe("disconnected");
    expect((savedPatch as unknown as { healthStatus: string }).healthStatus).toBe(
      "disconnected",
    );
  });

  it("enforces explicit confirmLivePublish for human LIVE publishing and allows MOCK_SANDBOX safely", async () => {
    const finalizedCalls: Array<Record<string, unknown>> = [];

    const mockRepo = {
      findIntegrationWithSecret: vi.fn(async (_ws: string, id: string) => ({
        id,
        workspaceId: "ws-1",
        platform: "facebook",
        displayName: id === "int-live" ? "FB Live" : "FB Sandbox",
        accountIdentifier: "page-123",
        endpointUrl: null,
        mode: id === "int-live" ? "live" : "mock_sandbox",
        encryptedCredentials: null,
        credentialHint: null,
        scopes: [],
        status: "active",
        healthStatus: id === "int-live" ? "healthy" : "mock_sandbox",
        lastHealthCheckAt: null,
        lastHealthError: null,
        tokenExpiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      reserveNewPublishingJob: vi.fn(async (params: Record<string, unknown>) => ({
        deduplicated: false,
        itemChannel: "facebook",
        job: {
          id: "job-1",
          workspaceId: "ws-1",
          contentItemId: params.contentItemId,
          approvedVersion: 2,
          calendarEntryId: null,
          integrationId: params.integrationId,
          platform: "facebook",
          executionMode: params.executionMode,
          idempotencyKey: params.idempotencyKey,
          mediaUrl: params.mediaUrl ?? null,
          status: "publishing",
          attemptCount: 1,
          maxAttempts: 3,
        },
        version: {
          title: "Bài viết Facebook đã duyệt",
          hook: "Hook nổi bật",
          body: "Nội dung chi tiết",
          cta: "Inbox ngay",
          hashtags: ["#AIMarketing"],
          seoMeta: null,
        },
      })),
      finalizePublishingAttempt: vi.fn(async (params: Record<string, unknown>) => {
        finalizedCalls.push(params);
        return {
          id: params.jobId,
          platform: "facebook",
          executionMode: params.executionMode,
          contentItemId: params.contentItemId,
          approvedVersion: 2,
          status: params.ok ? "published" : "failed",
          externalPostId: params.externalPostId ?? null,
          externalPostUrl: params.externalPostUrl ?? null,
          lastError: params.errorMessage ?? null,
          attemptCount: params.attemptNumber,
          maxAttempts: 3,
        };
      }),
    } as unknown as IntegrationsRepository;

    const service = new IntegrationsService(
      mockRepo,
      getPlatformAdapter,
      vi.fn(async () => {}),
    );

    await expect(
      service.publishContent({
        actor: USER_ACTOR,
        workspaceId: "ws-1",
        input: {
          contentItemId: "content-1",
          integrationId: "int-live",
          confirmLivePublish: false,
        },
        headerIdempotencyKey: "pub-live-12345678",
        correlationId: "corr-5",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const res = await service.publishContent({
      actor: USER_ACTOR,
      workspaceId: "ws-1",
      input: {
        contentItemId: "content-1",
        integrationId: "int-sandbox",
        confirmLivePublish: false,
      },
      headerIdempotencyKey: "pub-sandbox-12345678",
      correlationId: "corr-6",
    });

    expect(res.deduplicated).toBe(false);
    expect(res.job.status).toBe("published");
    expect(res.job.externalPostId).toMatch(/^mock_facebook_/);
    expect(res.job.externalPostUrl).toMatch(/^sandbox:\/\/facebook\//);
    expect(finalizedCalls[0]?.executionMode).toBe("mock_sandbox");
  });

  it("blocks retry mock_sandbox -> live escalation and enforces confirmLivePublish on LIVE retry (C1 & H5)", async () => {
    const reserveRetryMock = vi.fn();
    const mockRepo = {
      findPublishingJobById: vi.fn(async (_ws: string, jobId: string) => ({
        id: jobId,
        workspaceId: "ws-1",
        contentItemId: "content-1",
        approvedVersion: 1,
        integrationId: jobId === "job-escalate" ? "int-now-live" : "int-live",
        platform: "facebook",
        executionMode: jobId === "job-escalate" ? "mock_sandbox" : "live",
        status: "failed",
        attemptCount: 1,
        maxAttempts: 3,
      })),
      findIntegrationWithSecret: vi.fn(async () => ({
        id: "int-live",
        workspaceId: "ws-1",
        platform: "facebook",
        displayName: "FB Live",
        accountIdentifier: "page-1",
        endpointUrl: null,
        mode: "live",
        encryptedCredentials: null,
        credentialHint: null,
        scopes: [],
        status: "active",
        healthStatus: "healthy",
        lastHealthCheckAt: null,
        lastHealthError: null,
        tokenExpiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      reserveRetryAttempt: reserveRetryMock,
    } as unknown as IntegrationsRepository;

    const service = new IntegrationsService(
      mockRepo,
      getPlatformAdapter,
      vi.fn(async () => {}),
    );

    // 1) Escalating a failed mock_sandbox job after switching integration to LIVE MUST fail with ConflictError
    await expect(
      service.retryPublishingJob({
        actor: USER_ACTOR,
        workspaceId: "ws-1",
        jobId: "job-escalate",
        input: { confirmLivePublish: true, action: "retry" },
        correlationId: "corr-c1a",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    // 2) Retrying a LIVE job without confirmLivePublish MUST fail with ValidationError
    await expect(
      service.retryPublishingJob({
        actor: USER_ACTOR,
        workspaceId: "ws-1",
        jobId: "job-live",
        input: { confirmLivePublish: false, action: "retry" },
        correlationId: "corr-c1b",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Neither invalid retry burned an attempt count
    expect(reserveRetryMock).not.toHaveBeenCalled();
  });

  it("marks job as failed instead of stuck 'publishing' when adapter throws unexpectedly", async () => {
    let finalizedOk: boolean | null = null;
    let finalizedError = "";

    const mockRepo = {
      findIntegrationWithSecret: vi.fn(async () => ({
        id: "int-fb",
        workspaceId: "ws-1",
        platform: "facebook",
        displayName: "FB Sandbox",
        accountIdentifier: "page-1",
        endpointUrl: null,
        mode: "mock_sandbox",
        encryptedCredentials: null,
        credentialHint: null,
        scopes: [],
        status: "active",
        healthStatus: "mock_sandbox",
        lastHealthCheckAt: null,
        lastHealthError: null,
        tokenExpiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      reserveNewPublishingJob: vi.fn(async () => ({
        deduplicated: false,
        itemChannel: "facebook",
        job: {
          id: "job-crash",
          workspaceId: "ws-1",
          contentItemId: "content-1",
          approvedVersion: 1,
          calendarEntryId: null,
          integrationId: "int-fb",
          platform: "facebook",
          executionMode: "mock_sandbox",
          idempotencyKey: "pub-crash-12345678",
          mediaUrl: null,
          status: "publishing",
          attemptCount: 1,
          maxAttempts: 3,
        },
        version: {
          title: "Crash test",
          hook: "Hook",
          body: "Body",
          cta: "CTA",
          hashtags: [],
          seoMeta: null,
        },
      })),
      finalizePublishingAttempt: vi.fn(async (params: Record<string, unknown>) => {
        finalizedOk = Boolean(params.ok);
        finalizedError = String(params.errorMessage ?? "");
        return {
          id: "job-crash",
          platform: "facebook",
          executionMode: "mock_sandbox",
          contentItemId: "content-1",
          approvedVersion: 1,
          status: "failed",
          externalPostId: null,
          lastError: finalizedError,
          attemptCount: 1,
          maxAttempts: 3,
        };
      }),
    } as unknown as IntegrationsRepository;

    const crashingAdapterFactory = (() => ({
      platform: "facebook" as const,
      checkHealth: vi.fn(),
      publish: vi.fn(async () => {
        throw new Error(
          "Unexpected crash with Bearer super_secret_token_xyz and Basic dXNlcjpwYXNz",
        );
      }),
    })) as unknown as typeof getPlatformAdapter;

    const service = new IntegrationsService(
      mockRepo,
      crashingAdapterFactory,
      vi.fn(async () => {}),
    );

    const result = await service.publishContent({
      actor: USER_ACTOR,
      workspaceId: "ws-1",
      input: {
        contentItemId: "content-1",
        integrationId: "int-fb",
        confirmLivePublish: false,
      },
      headerIdempotencyKey: "pub-crash-12345678",
      correlationId: "corr-9",
    });

    expect(result.job.status).toBe("failed");
    expect(finalizedOk).toBe(false);
    expect(finalizedError).not.toContain("super_secret_token_xyz");
    expect(finalizedError).not.toContain("dXNlcjpwYXNz");
  });

  it("scrubs Basic auth, Meta EAA, Google ya29, query access_token, and exact secrets (H3)", () => {
    const raw =
      "Upstream error: Basic dXNlcjpwYXNz access_token=tok123456789 EAABcdefghijklmnop123456 ya29.a0AfB_secret_google_token_1234 myCustomAppPass99";
    const scrubbed = scrubExactSecrets(raw, ["myCustomAppPass99"]);
    expect(scrubbed).not.toContain("dXNlcjpwYXNz");
    expect(scrubbed).not.toContain("tok123456789");
    expect(scrubbed).not.toContain("EAABcdefghijklmnop123456");
    expect(scrubbed).not.toContain("ya29.a0AfB_secret_google_token_1234");
    expect(scrubbed).not.toContain("myCustomAppPass99");
    expect(scrubSensitiveString("Authorization: Basic Zm9vOmJhcg==")).toContain(
      "Basic [REDACTED]",
    );
  });

  it("TikTok LIVE adapter rejects SCRIPT_ONLY and catches invalid mediaUrl inside publish result (L2)", async () => {
    const adapter = getPlatformAdapter("tiktok");
    const scriptOnly = await adapter.publish!(
      {
        integrationId: "int-tt",
        platform: "tiktok",
        mode: "live",
        accountIdentifier: "@brand",
        endpointUrl: null,
        credentials: { accessToken: "tiktok_token_12345678" },
        tokenExpiresAt: null,
      },
      {
        contentItemId: "content-tt",
        approvedVersion: 1,
        title: "Kịch bản TikTok 45s",
        hook: "Bạn có biết...",
        body: "Scene 1...",
        cta: "Follow ngay",
        hashtags: ["#tiktok"],
        seoMeta: undefined,
        mediaUrl: null,
      },
    );
    expect(scriptOnly.ok).toBe(false);
    expect(scriptOnly.errorMessage).toContain("SCRIPT_ONLY");

    // SSRF mediaUrl returns { ok: false } instead of throwing unhandled error (L2)
    const ssrfRes = await adapter.publish!(
      {
        integrationId: "int-tt",
        platform: "tiktok",
        mode: "live",
        accountIdentifier: "@brand",
        endpointUrl: null,
        credentials: { accessToken: "tiktok_token_12345678" },
        tokenExpiresAt: null,
      },
      {
        contentItemId: "content-tt",
        approvedVersion: 1,
        title: "SSRF video",
        hook: "Hook",
        body: "Body",
        cta: "CTA",
        hashtags: [],
        seoMeta: undefined,
        mediaUrl: "https://127.0.0.1/video.mp4",
      },
    );
    expect(ssrfRes.ok).toBe(false);
    expect(ssrfRes.errorMessage).toContain("SSRF");
  });

  it("blocks analytics-only integrations (GA4) and paused integrations", async () => {
    const mockRepo = {
      findIntegrationWithSecret: vi.fn(async (_ws: string, id: string) => ({
        id,
        workspaceId: "ws-1",
        platform: id === "int-ga4" ? "ga4" : "facebook",
        displayName: id,
        accountIdentifier: "acc-1",
        endpointUrl: null,
        mode: "mock_sandbox",
        encryptedCredentials: null,
        credentialHint: null,
        scopes: [],
        status: id === "int-paused" ? "paused" : "active",
        healthStatus: "mock_sandbox",
        lastHealthCheckAt: null,
        lastHealthError: null,
        tokenExpiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    } as unknown as IntegrationsRepository;

    const service = new IntegrationsService(
      mockRepo,
      getPlatformAdapter,
      vi.fn(async () => {}),
    );

    await expect(
      service.publishContent({
        actor: USER_ACTOR,
        workspaceId: "ws-1",
        input: {
          contentItemId: "content-1",
          integrationId: "int-ga4",
          confirmLivePublish: false,
        },
        headerIdempotencyKey: null,
        correlationId: "corr-7",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.publishContent({
        actor: USER_ACTOR,
        workspaceId: "ws-1",
        input: {
          contentItemId: "content-1",
          integrationId: "int-paused",
          confirmLivePublish: false,
        },
        headerIdempotencyKey: null,
        correlationId: "corr-10",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("supports multi-industry public Website CMS collections while blocking sensitive tables & empty payloads", () => {
    expect(ALLOWED_CMS_COLLECTIONS).toContain("products");
    expect(ALLOWED_CMS_COLLECTIONS).toContain("services");
    expect(ALLOWED_CMS_COLLECTIONS).toContain("blog_posts");
    expect(isAllowedCmsCollection("products")).toBe(true);
    expect(isAllowedCmsCollection("real_estate_listings")).toBe(true);
    expect(isAllowedCmsCollection("accounts")).toBe(false);
    expect(isAllowedCmsCollection("payments")).toBe(false);
    expect(isAllowedCmsCollection("leads")).toBe(false);
    expect(isAllowedCmsCollection("sessions")).toBe(false);
    expect(isAllowedCmsCollection("orders")).toBe(false);

    expect(
      cmsMutationSchema.safeParse({
        action: "create",
        collection: "products",
        data: { title: "Ghế công thái học Pro", price: 4500000 },
      }).success,
    ).toBe(true);

    expect(
      cmsMutationSchema.safeParse({
        action: "update",
        collection: "courses",
        id: 12,
        data: { title: "Khóa học AI cập nhật" },
      }).success,
    ).toBe(true);

    expect(
      cmsMutationSchema.safeParse({
        action: "create",
        collection: "accounts",
        data: { email: "attacker@example.com" },
      }).success,
    ).toBe(false);

    expect(
      cmsMutationSchema.safeParse({
        action: "update",
        collection: "payments",
        id: 1,
        data: { status: "paid" },
      }).success,
    ).toBe(false);

    expect(
      cmsMutationSchema.safeParse({
        action: "update",
        collection: "orders",
        id: 1,
        data: { status: "completed" },
      }).success,
    ).toBe(false);

    expect(
      cmsMutationSchema.safeParse({
        action: "update",
        collection: "courses",
        id: 12,
        data: {},
      }).success,
    ).toBe(false);
  });
});
