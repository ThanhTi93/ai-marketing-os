import { describe, expect, it, vi } from "vitest";
import { recordAuditLog } from "@/core/security/audit";
import { checkDatabaseHealth, type Database } from "@/database";

vi.mock("@/database", () => ({
  checkDatabaseHealth: vi.fn(),
  getDb: vi.fn(),
}));

describe("Audit Log Redaction & Health API Route", () => {
  it("persists tokenPrefix while redacting secret fields in recordAuditLog", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    const insert = vi.fn().mockReturnValue({ values });
    const fakeDb = { insert } as unknown as Pick<Database, "insert">;

    await recordAuditLog(
      {
        workspaceId: "ws-1",
        actorType: "user",
        actorId: "u-1",
        action: "service_account.created",
        resourceType: "service_account",
        resourceId: "sa-1",
        correlationId: "corr-audit-1",
        metadata: {
          tokenPrefix: "amos_sk_abcdef12",
          rawToken: "amos_sk_abcdef1234567890abcdef1234567890",
          password: "secret",
        },
      },
      fakeDb,
    );

    expect(values).toHaveBeenCalledTimes(1);
    const persisted = values.mock.calls[0]?.[0];
    expect(persisted.metadata.tokenPrefix).toBe("amos_sk_abcdef12");
    expect(persisted.metadata.rawToken).toBe("[REDACTED]");
    expect(persisted.metadata.password).toBe("[REDACTED]");
  });

  it("GET /api/health returns 200 when env & DB are healthy and 503 when env is missing", async () => {
    vi.mocked(checkDatabaseHealth).mockResolvedValue({
      connected: true,
      latencyMs: 3,
    });
    const prevEnv = { ...process.env };
    try {
      process.env.DATABASE_URL =
        "postgresql://postgres:postgres@localhost:5432/ai_marketing_os";
      process.env.BETTER_AUTH_SECRET =
        "test-secret-with-at-least-32-characters-123456";
      process.env.BETTER_AUTH_URL = "http://localhost:3000";
      process.env.ENCRYPTION_MASTER_KEY =
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

      const { GET } = await import("@/app/api/health/route");
      const resOk = await GET(
        new Request("http://localhost:3000/api/health", {
          headers: { "x-correlation-id": "health-ok-1" },
        }),
      );
      expect(resOk.status).toBe(200);
      expect(resOk.headers.get("x-correlation-id")).toBe("health-ok-1");
      const bodyOk = await resOk.json();
      expect(bodyOk.success).toBe(true);
      expect(bodyOk.data.status).toBe("ok");

      // Missing secret -> 503 degraded without leaking secrets
      delete process.env.BETTER_AUTH_SECRET;
      const resDegraded = await GET(
        new Request("http://localhost:3000/api/health"),
      );
      expect(resDegraded.status).toBe(503);
      const bodyDegraded = await resDegraded.json();
      expect(bodyDegraded.success).toBe(false);
      expect(bodyDegraded.data.status).toBe("degraded");
    } finally {
      process.env = prevEnv;
    }
  });
});
