import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "@/core/security/encryption";
import {
  canManageTargetRole,
  hasPermission,
  SYSTEM_ROLE_DEFINITIONS,
} from "@/core/security/permissions";
import { SlidingWindowRateLimiter } from "@/core/security/rate-limit";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import {
  generateServiceToken,
  SERVICE_TOKEN_PREFIX,
  verifyServiceTokenHash,
} from "@/core/security/tokens";
import { redactSensitiveData } from "@/lib/logger";
import { formatDateTime, isValidIanaTimeZone } from "@/lib/utils";

const TEST_MASTER_KEY =
  "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

describe("Security Primitives", () => {
  describe("AES-256-GCM encryption", () => {
    it("encrypts and decrypts secrets with unique IVs", () => {
      const secret = "sk-live-secret-token-value-123";
      const c1 = encryptSecret(secret, TEST_MASTER_KEY);
      const c2 = encryptSecret(secret, TEST_MASTER_KEY);

      expect(c1).not.toBe(c2);
      expect(c1.startsWith("v1:")).toBe(true);
      expect(decryptSecret(c1, TEST_MASTER_KEY)).toBe(secret);
      expect(decryptSecret(c2, TEST_MASTER_KEY)).toBe(secret);
    });

    it("detects ciphertext tampering and non-hex payloads", () => {
      const encrypted = encryptSecret("sensitive-oauth-token", TEST_MASTER_KEY);
      const parts = encrypted.split(":");
      const tampered = [parts[0], parts[1], parts[2], "00".repeat(20)].join(":");
      expect(() => decryptSecret(tampered, TEST_MASTER_KEY)).toThrow();
      expect(() =>
        decryptSecret("v1:zzzz:zzzz:zzzz", TEST_MASTER_KEY),
      ).toThrow();
    });

    it("rejects invalid master key format", () => {
      expect(() => encryptSecret("hello", "short-key")).toThrow();
    });
  });

  describe("Service Account tokens", () => {
    it("generates prefixed tokens and validates constant-time hash", () => {
      const generated = generateServiceToken();
      expect(generated.rawToken.startsWith(SERVICE_TOKEN_PREFIX)).toBe(true);
      expect(generated.tokenPrefix).toBe(generated.rawToken.slice(0, 16));
      expect(generated.tokenHash).toHaveLength(64);
      expect(
        verifyServiceTokenHash(generated.rawToken, generated.tokenHash),
      ).toBe(true);
      expect(
        verifyServiceTokenHash(
          `${SERVICE_TOKEN_PREFIX}wrongtoken`,
          generated.tokenHash,
        ),
      ).toBe(false);
      expect(verifyServiceTokenHash("invalid_prefix", generated.tokenHash)).toBe(
        false,
      );
    });
  });

  describe("RBAC permissions & role hierarchy", () => {
    const bySlug = new Map(
      SYSTEM_ROLE_DEFINITIONS.map((r) => [r.slug, r.permissions]),
    );

    it("grants wildcard access to owner", () => {
      const ownerPerms = bySlug.get("owner")!;
      expect(hasPermission(ownerPerms, "workspace:delete")).toBe(true);
      expect(hasPermission(ownerPerms, "publishing:execute")).toBe(true);
    });

    it("restricts editor, reviewer, and viewer appropriately", () => {
      const editorPerms = bySlug.get("editor")!;
      const reviewerPerms = bySlug.get("reviewer")!;
      const viewerPerms = bySlug.get("viewer")!;

      expect(hasPermission(editorPerms, "content:write")).toBe(true);
      expect(hasPermission(editorPerms, "content:approve")).toBe(false);
      expect(hasPermission(editorPerms, "service_accounts:manage")).toBe(false);

      expect(hasPermission(reviewerPerms, "content:approve")).toBe(true);
      expect(hasPermission(reviewerPerms, "content:write")).toBe(false);

      expect(hasPermission(viewerPerms, "analytics:read")).toBe(true);
      expect(hasPermission(viewerPerms, "workspace:manage")).toBe(false);
    });

    it("enforces vertical role hierarchy preventing admin->owner escalation", () => {
      expect(canManageTargetRole("owner", "owner")).toBe(true);
      expect(canManageTargetRole("owner", "admin")).toBe(true);
      expect(canManageTargetRole("admin", "owner")).toBe(false);
      expect(canManageTargetRole("admin", "admin")).toBe(false);
      expect(canManageTargetRole("admin", "editor")).toBe(true);
      expect(canManageTargetRole("admin", "viewer")).toBe(true);
      expect(canManageTargetRole("editor", "viewer")).toBe(true);
      expect(canManageTargetRole("viewer", "editor")).toBe(false);
    });
  });

  describe("SSRF URL guard", () => {
    it("permits valid public HTTPS URLs", () => {
      const url = assertSafeOutboundUrl("https://api.example.com/webhooks/v1");
      expect(url.hostname).toBe("api.example.com");
    });

    it.each([
      "http://localhost:3000/internal",
      "http://localhost./admin",
      "http://metadata.google.internal./computeMetadata/v1/",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.5/secret",
      "http://172.16.0.1/internal",
      "http://192.168.1.10/router",
      "http://[::1]/loopback",
      "http://[::ffff:127.0.0.1]/mapped",
      "http://[64:ff9b::127.0.0.1]/nat64",
      "http://[ff02::1]/multicast",
      "http://[2002:7f00:1::]/6to4",
      "file:///etc/passwd",
      "https://user:pass@example.com/hook",
    ])("blocks unsafe URL: %s", (unsafeUrl) => {
      expect(() => assertSafeOutboundUrl(unsafeUrl)).toThrow();
    });
  });

  describe("SlidingWindowRateLimiter", () => {
    it("enforces limit within window and recovers after window passes", () => {
      const limiter = new SlidingWindowRateLimiter({
        maxRequests: 2,
        windowMs: 1000,
      });

      const t0 = 10_000;
      expect(limiter.check("ip:1", t0).allowed).toBe(true);
      expect(limiter.check("ip:1", t0 + 100).allowed).toBe(true);

      const blocked = limiter.check("ip:1", t0 + 200);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

      expect(limiter.check("ip:1", t0 + 1100).allowed).toBe(true);
    });

    it("enforces hard LRU capacity cap under active-window saturation", () => {
      const limiter = new SlidingWindowRateLimiter({
        maxRequests: 5,
        windowMs: 60_000,
        maxEntries: 50,
      });

      const now = 50_000;
      for (let i = 0; i < 200; i++) {
        limiter.check(`spoofed-ip:${i}`, now + i);
      }
      expect(limiter.size).toBeLessThanOrEqual(50);
    });
  });

  describe("Logger secret redaction & Timezone resilience", () => {
    it("redacts secrets in nested fields and Error.message while preserving safe tokenPrefix", () => {
      const redacted = redactSensitiveData({
        email: "user@example.com",
        password: "SuperSecretPassword!",
        tokenPrefix: "amos_sk_12345678",
        err: new Error(
          "Failed connecting to postgresql://postgres:TopSecret123@db:5432/app with Bearer eyJsecret",
        ),
        nested: {
          apiKey: "sk-12345",
          accessToken: "ya29.secret",
          rawServiceToken:
            "amos_sk_0123456789abcdef0123456789abcdef",
          safeField: "visible",
        },
      }) as Record<string, unknown>;

      expect(redacted.email).toBe("user@example.com");
      expect(redacted.password).toBe("[REDACTED]");
      expect(redacted.tokenPrefix).toBe("amos_sk_12345678");

      const errObj = redacted.err as { name: string; message: string };
      expect(errObj.message).not.toContain("TopSecret123");
      expect(errObj.message).not.toContain("eyJsecret");

      const nested = redacted.nested as Record<string, unknown>;
      expect(nested.apiKey).toBe("[REDACTED]");
      expect(nested.accessToken).toBe("[REDACTED]");
      expect(nested.rawServiceToken).toBe("[REDACTED]");
      expect(nested.safeField).toBe("visible");
    });

    it("validates IANA timezones and falls back safely in formatDateTime", () => {
      expect(isValidIanaTimeZone("Asia/Ho_Chi_Minh")).toBe(true);
      expect(isValidIanaTimeZone("Invalid/Zone_Typo")).toBe(false);
      expect(() =>
        formatDateTime(new Date("2026-11-24T08:00:00Z"), "Invalid/Zone_Typo"),
      ).not.toThrow();
    });
  });
});
