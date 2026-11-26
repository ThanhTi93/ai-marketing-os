import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  ConflictError,
  ForbiddenError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from "@/core/errors/app-error";
import { parseEnv } from "@/lib/env";

describe("Environment Validation & API Envelopes", () => {
  const validEnv = {
    NODE_ENV: "test",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    APP_TIMEZONE: "Asia/Ho_Chi_Minh",
    LOG_LEVEL: "error",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/ai_marketing_os",
    BETTER_AUTH_SECRET: "this-is-a-secure-32-character-secret-key-for-tests",
    BETTER_AUTH_URL: "http://localhost:3000",
    ENCRYPTION_MASTER_KEY:
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  };

  it("parses valid environment configuration and rejects bad timezone", () => {
    const parsed = parseEnv(validEnv);
    expect(parsed.APP_TIMEZONE).toBe("Asia/Ho_Chi_Minh");
    expect(parsed.TRUST_PROXY).toBe(false);

    expect(() =>
      parseEnv({ ...validEnv, APP_TIMEZONE: "Not/A_Zone" }),
    ).toThrow(/APP_TIMEZONE/);
  });

  it("rejects weak BETTER_AUTH_SECRET and invalid ENCRYPTION_MASTER_KEY", () => {
    expect(() =>
      parseEnv({ ...validEnv, BETTER_AUTH_SECRET: "too-short" }),
    ).toThrow(/BETTER_AUTH_SECRET/);

    expect(() =>
      parseEnv({ ...validEnv, ENCRYPTION_MASTER_KEY: "not-hex" }),
    ).toThrow(/ENCRYPTION_MASTER_KEY/);

    expect(() =>
      parseEnv({ ...validEnv, DATABASE_URL: "mysql://localhost/db" }),
    ).toThrow(/DATABASE_URL/);
  });

  it("parses valid JSON and throws 400 ValidationError on malformed JSON or wrong Content-Type", async () => {
    const validReq = new Request("http://localhost:3000/api/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Test" }),
    });
    expect(await parseJsonBody(validReq)).toEqual({ name: "Test" });

    const malformedReq = new Request("http://localhost:3000/api/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad json",
    });
    await expect(parseJsonBody(malformedReq)).rejects.toThrow(ValidationError);

    const wrongTypeReq = new Request("http://localhost:3000/api/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ name: "Test" }),
    });
    await expect(parseJsonBody(wrongTypeReq)).rejects.toThrow(ValidationError);
  });

  it("propagates safe correlation IDs and generates fallback UUIDs", () => {
    const reqWithId = new Request("http://localhost:3000/api/health", {
      headers: { "x-correlation-id": "req-123.abc" },
    });
    expect(extractCorrelationId(reqWithId)).toBe("req-123.abc");

    const reqUnsafe = new Request("http://localhost:3000/api/health", {
      headers: { "x-correlation-id": "<script>alert(1)</script>" },
    });
    expect(extractCorrelationId(reqUnsafe)).not.toContain("<script>");
  });

  it("serializes standard success, error, and PG 23505 conflict envelopes", async () => {
    const okRes = apiSuccess({ hello: "world" }, "corr-1", 201);
    expect(okRes.status).toBe(201);
    expect(okRes.headers.get("x-correlation-id")).toBe("corr-1");
    const okBody = await okRes.json();
    expect(okBody.success).toBe(true);
    expect(okBody.data).toEqual({ hello: "world" });

    const zodResult = z
      .object({ name: z.string().min(3) })
      .safeParse({ name: "a" });
    expect(zodResult.success).toBe(false);
    const valRes = apiError(
      !zodResult.success ? zodResult.error : null,
      "corr-2",
    );
    expect(valRes.status).toBe(400);
    const valBody = await valRes.json();
    expect(valBody.error.code).toBe("VALIDATION_ERROR");

    expect(apiError(new UnauthorizedError(), "c").status).toBe(401);
    expect(apiError(new ForbiddenError(), "c").status).toBe(403);
    expect(apiError(new ConflictError(), "c").status).toBe(409);

    // PostgreSQL unique violation (23505) maps cleanly to 409 Conflict
    const pgUniqueErr = Object.assign(new Error("duplicate key"), {
      cause: { code: "23505" },
    });
    const pgRes = apiError(pgUniqueErr, "corr-pg");
    expect(pgRes.status).toBe(409);
    const pgBody = await pgRes.json();
    expect(pgBody.error.code).toBe("CONFLICT");

    const rateRes = apiError(new RateLimitError(45), "corr-rate");
    expect(rateRes.status).toBe(429);
    expect(rateRes.headers.get("Retry-After")).toBe("45");

    const errRes = apiError(new Error("DB password leaked in SQL"), "corr-500");
    expect(errRes.status).toBe(500);
    const errBody = await errRes.json();
    expect(errBody.error.code).toBe("INTERNAL_ERROR");
    expect(errBody.error.message).not.toContain("DB password");
  });
});
