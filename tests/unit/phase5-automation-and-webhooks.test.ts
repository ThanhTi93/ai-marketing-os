import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_WORKFLOW_TEMPLATES } from "@/config/default-workflows";
import {
  ConflictError,
  UnauthorizedError,
  ValidationError,
} from "@/core/errors/app-error";
import { encryptSecret } from "@/core/security/encryption";
import {
  extractIdempotencyKey,
  hashCanonicalPayload,
} from "@/core/security/idempotency";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import {
  generateWebhookSecret,
  signWebhookPayload,
  verifyWebhookSignature,
  WEBHOOK_DELIVERY_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from "@/core/security/webhook-hmac";
import { resetEnvCacheForTesting } from "@/lib/env";
import { AutomationService } from "@/modules/automation/service";
import type { UserActor } from "@/types/auth";

const TEST_MASTER_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const TEST_USER: UserActor = {
  type: "user",
  userId: "user-admin-1",
  email: "admin@example.com",
  name: "Admin",
  ipAddress: "127.0.0.1",
};

describe("Phase 5 — HMAC-SHA256 Webhook Auth, Canonical Idempotency & SSRF", () => {
  it("verifies valid canonical signature and rejects tampered payload, bad timestamp digits, or expired timestamp", () => {
    const { secret } = generateWebhookSecret();
    const nowMs = Date.now();
    const timestamp = String(Math.floor(nowMs / 1000));
    const deliveryId = "n8n-deliv-20261124-0001";
    const rawBody = JSON.stringify({
      event: "workflow.ping",
      workflowSlug: "daily-marketing-pipeline",
    });

    const signature = signWebhookPayload({
      secret,
      timestamp,
      deliveryId,
      rawBody,
    });

    const verified = verifyWebhookSignature({
      secret,
      timestampHeader: timestamp,
      deliveryIdHeader: deliveryId,
      signatureHeader: signature,
      rawBody,
      nowMs,
    });
    expect(verified.deliveryId).toBe(deliveryId);
    expect(verified.payloadHash).toMatch(/^[0-9a-f]{64}$/);

    // Tampered body -> rejected
    expect(() =>
      verifyWebhookSignature({
        secret,
        timestampHeader: timestamp,
        deliveryIdHeader: deliveryId,
        signatureHeader: signature,
        rawBody: rawBody.replace("ping", "failed"),
        nowMs,
      }),
    ).toThrow(UnauthorizedError);

    // 11-digit malformed timestamp -> rejected
    expect(() =>
      verifyWebhookSignature({
        secret,
        timestampHeader: "12345678901",
        deliveryIdHeader: deliveryId,
        signatureHeader: signature,
        rawBody,
        nowMs,
      }),
    ).toThrow(UnauthorizedError);

    // Expired timestamp (>300s old) -> rejected
    const staleTimestamp = String(Math.floor(nowMs / 1000) - 600);
    const staleSig = signWebhookPayload({
      secret,
      timestamp: staleTimestamp,
      deliveryId,
      rawBody,
    });
    expect(() =>
      verifyWebhookSignature({
        secret,
        timestampHeader: staleTimestamp,
        deliveryIdHeader: deliveryId,
        signatureHeader: staleSig,
        rawBody,
        nowMs,
      }),
    ).toThrow(UnauthorizedError);
  });

  it("canonicalizes nested JSON object keys deterministically for Idempotency-Key hashing", () => {
    const h1 = hashCanonicalPayload({
      workflowSlug: "daily-marketing-pipeline",
      summary: { b: 2, a: 1, nested: { y: "yes", x: "no" } },
    });
    const h2 = hashCanonicalPayload({
      summary: { nested: { x: "no", y: "yes" }, a: 1, b: 2 },
      workflowSlug: "daily-marketing-pipeline",
    });
    expect(h1).toBe(h2);

    const okReq = new Request("http://localhost:3000/api/test", {
      headers: { "idempotency-key": "daily-run-2026-11-24" },
    });
    expect(extractIdempotencyKey(okReq)).toBe("daily-run-2026-11-24");

    const badReq = new Request("http://localhost:3000/api/test", {
      headers: { "idempotency-key": "short" },
    });
    expect(() => extractIdempotencyKey(badReq)).toThrow(ValidationError);
  });

  it("blocks single-label internal hostnames and IPv4-compatible IPv6 SSRF URLs", () => {
    expect(() => assertSafeOutboundUrl("https://postgres:5432/")).toThrow(
      ValidationError,
    );
    expect(() => assertSafeOutboundUrl("https://n8n/webhook")).toThrow(
      ValidationError,
    );
    expect(() => assertSafeOutboundUrl("https://[::127.0.0.1]/")).toThrow(
      ValidationError,
    );
    expect(
      assertSafeOutboundUrl("https://hooks.example.com/n8n").hostname,
    ).toBe("hooks.example.com");
  });
});

describe("Phase 5 — AutomationService Tenant Isolation, Replay & Secret Hygiene", () => {
  it("encrypts rotated HMAC secret, never logs plaintext, and blocks SSRF n8nWebhookUrl", async () => {
    const prevEnv = { ...process.env };
    try {
      process.env.DATABASE_URL =
        "postgresql://postgres:postgres@localhost:5432/ai_marketing_os";
      process.env.BETTER_AUTH_SECRET =
        "test-secret-with-at-least-32-characters-123456";
      process.env.BETTER_AUTH_URL = "http://localhost:3000";
      process.env.ENCRYPTION_MASTER_KEY = TEST_MASTER_KEY;
      resetEnvCacheForTesting();

      const updateWorkflowDefinition = vi
        .fn()
        .mockImplementation(async (_wsId, id, patch) => ({
          id,
          workspaceId: "ws-1",
          slug: "daily-marketing-pipeline",
          name: "Daily Pipeline",
          description: "",
          workflowType: "daily_pipeline",
          scheduleCron: "0 7 * * *",
          timezone: "Asia/Ho_Chi_Minh",
          n8nWorkflowId: null,
          n8nWebhookUrl: null,
          hasWebhookSecret: Boolean(patch.encryptedWebhookSecret),
          webhookSecretHint: patch.webhookSecretHint ?? null,
          isEnabled: true,
          maxRetries: 3,
          templateFile: "01-daily-marketing-pipeline.json",
          config: {},
          createdAt: new Date(),
          updatedAt: new Date(),
        }));
      const audit = vi.fn().mockResolvedValue(undefined);
      const service = new AutomationService(
        { updateWorkflowDefinition } as never,
        audit,
      );

      await expect(
        service.updateWorkflowDefinition(
          TEST_USER,
          "ws-1",
          "wf-1",
          { n8nWebhookUrl: "https://127.0.0.1:5678/webhook/test" },
          "corr-ssrf",
        ),
      ).rejects.toThrow(ValidationError);

      const rotated = await service.updateWorkflowDefinition(
        TEST_USER,
        "ws-1",
        "wf-1",
        { rotateWebhookSecret: true },
        "corr-rot",
      );
      expect(rotated.webhookSecret).toMatch(/^amos_whsec_/);
      expect(JSON.stringify(audit.mock.calls[0])).not.toContain(
        rotated.webhookSecret,
      );
    } finally {
      process.env = prevEnv;
      resetEnvCacheForTesting();
    }
  });

  it("enforces strict per-workspace, per-enabled-workflow HMAC secret (no global cross-tenant fallback) & atomic replay block", async () => {
    const prevEnv = { ...process.env };
    try {
      process.env.DATABASE_URL =
        "postgresql://postgres:postgres@localhost:5432/ai_marketing_os";
      process.env.BETTER_AUTH_SECRET =
        "test-secret-with-at-least-32-characters-123456";
      process.env.BETTER_AUTH_URL = "http://localhost:3000";
      process.env.ENCRYPTION_MASTER_KEY = TEST_MASTER_KEY;
      // Even if a global env secret exists, it MUST NOT authenticate arbitrary tenants!
      process.env.N8N_WEBHOOK_SECRET = "global-secret-that-must-not-bypass-tenants";
      resetEnvCacheForTesting();

      const { secret: ws1Secret } = generateWebhookSecret();
      const encryptedWs1 = encryptSecret(ws1Secret, TEST_MASTER_KEY);
      const seenDeliveries = new Set<string>();

      const mockRepo = {
        findEnabledWorkflowWebhookSecret: vi
          .fn()
          .mockImplementation(async (wsId: string, slug: string) => {
            if (wsId === "ws-1" && slug === "workflow-error-handler") {
              return {
                id: "wf-1",
                slug: "workflow-error-handler",
                encryptedWebhookSecret: encryptedWs1,
              };
            }
            return null;
          }),
        processInboundWebhookAtomically: vi
          .fn()
          .mockImplementation(async (p) => {
            if (seenDeliveries.has(`${p.workspaceId}:${p.deliveryId}`)) {
              throw new ConflictError("Replay blocked");
            }
            seenDeliveries.add(`${p.workspaceId}:${p.deliveryId}`);
            return {
              delivery: { id: "del-1", deliveryId: p.deliveryId },
              run: { id: "run-1", workflowSlug: p.workflowSlug, status: "failed" },
            };
          }),
      };

      const service = new AutomationService(
        mockRepo as never,
        vi.fn().mockResolvedValue(undefined),
      );

      const rawBody = JSON.stringify({
        event: "workflow.failed",
        workflowSlug: "workflow-error-handler",
        step: "run_research",
        errorMessage: "Timeout calling upstream with key sk-proj-LeakSecret1234567890",
      });
      const ts = String(Math.floor(Date.now() / 1000));
      const deliveryId = "n8n-err-delivery-001";

      // 1. Global N8N_WEBHOOK_SECRET CANNOT authenticate ws-2 -> 401
      const globalSig = signWebhookPayload({
        secret: process.env.N8N_WEBHOOK_SECRET,
        timestamp: ts,
        deliveryId,
        rawBody,
      });
      await expect(
        service.handleInboundN8nWebhook({
          workspaceId: "ws-2",
          rawBody,
          headers: new Headers({
            [WEBHOOK_TIMESTAMP_HEADER]: ts,
            [WEBHOOK_DELIVERY_HEADER]: deliveryId,
            [WEBHOOK_SIGNATURE_HEADER]: globalSig,
          }),
          correlationId: "corr-cross-tenant",
        }),
      ).rejects.toThrow(UnauthorizedError);

      // 2. Valid ws-1 workflow-specific secret succeeds & scrubs secrets
      const validSig = signWebhookPayload({
        secret: ws1Secret,
        timestamp: ts,
        deliveryId,
        rawBody,
      });
      const validHeaders = new Headers({
        [WEBHOOK_TIMESTAMP_HEADER]: ts,
        [WEBHOOK_DELIVERY_HEADER]: deliveryId,
        [WEBHOOK_SIGNATURE_HEADER]: validSig,
      });

      const first = await service.handleInboundN8nWebhook({
        workspaceId: "ws-1",
        rawBody,
        headers: validHeaders,
        correlationId: "corr-wh-1",
      });
      expect(first.run?.id).toBe("run-1");
      const persistedArg =
        mockRepo.processInboundWebhookAtomically.mock.calls[0]?.[0];
      expect(JSON.stringify(persistedArg)).not.toContain("LeakSecret1234567890");

      // 3. Replay with exact same deliveryId -> 409 ConflictError
      await expect(
        service.handleInboundN8nWebhook({
          workspaceId: "ws-1",
          rawBody,
          headers: validHeaders,
          correlationId: "corr-wh-2",
        }),
      ).rejects.toThrow(ConflictError);
    } finally {
      process.env = prevEnv;
      resetEnvCacheForTesting();
    }
  });
});

describe("Phase 5 — Importable n8n Workflow JSON Integrity", () => {
  it("verifies all 5 n8n workflow JSON files parse cleanly, use Asia/Ho_Chi_Minh, contain zero secrets, and secure Workflow 02", () => {
    expect(DEFAULT_WORKFLOW_TEMPLATES).toHaveLength(5);

    for (const tpl of DEFAULT_WORKFLOW_TEMPLATES) {
      const fullPath = path.join(
        process.cwd(),
        "n8n",
        "workflows",
        tpl.templateFile,
      );
      const raw = fs.readFileSync(fullPath, "utf8");
      const parsed = JSON.parse(raw) as {
        name: string;
        nodes: Array<{ type?: string; parameters?: Record<string, unknown> }>;
        settings?: { timezone?: string };
      };

      expect(parsed.name).toBeTruthy();
      expect(Array.isArray(parsed.nodes) && parsed.nodes.length >= 2).toBe(true);
      expect(parsed.settings?.timezone).toBe("Asia/Ho_Chi_Minh");

      // Zero hardcoded secrets/tokens
      expect(raw).not.toMatch(/amos_sk_[a-f0-9]{16,}/i);
      expect(raw).not.toMatch(/amos_whsec_[a-f0-9]{16,}/i);
      expect(raw).not.toMatch(/sk-proj-|AIzaSy/);

      if (tpl.slug === "content-review-revision-loop") {
        const trigger = parsed.nodes.find(
          (n) => n.type === "n8n-nodes-base.webhook",
        );
        expect(trigger?.parameters?.authentication).toBe("headerAuth");
        expect(raw).toContain("encodeURIComponent");
        expect(raw).toContain(".first().json");
      }
      if (tpl.slug === "daily-analytics-report") {
        expect(raw).toContain("totalCostUsd");
        expect(raw).not.toContain("data.summary");
      }
    }
  });
});
