import { describe, expect, it, vi } from "vitest";
import { MockAIProvider } from "@/core/ai/providers/mock-provider";
import { ForbiddenError, ValidationError } from "@/core/errors/app-error";
import { decryptSecret } from "@/core/security/encryption";
import type { AgentRepository } from "@/modules/agents/repository";
import { createAgentSchema } from "@/modules/agents/schemas";
import { AgentService } from "@/modules/agents/service";
import type { ServiceActor, UserActor } from "@/types/auth";

const TEST_MASTER_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("AgentService — Provider Security, RBAC Overrides, Redaction & Execution", () => {
  const adminActor: UserActor = {
    type: "user",
    userId: "user-admin-1",
    email: "admin@example.com",
    name: "Admin",
    ipAddress: "127.0.0.1",
  };

  const serviceActor: ServiceActor = {
    type: "service",
    serviceAccountId: "sa-n8n-1",
    serviceAccountName: "n8n-daily",
    workspaceId: "ws-1",
    scopes: ["agents:execute", "workspace:read"],
    ipAddress: "127.0.0.1",
  };

  it("encrypts provider API keys, blocks SSRF/HTTP baseUrl, and prevents key exfiltration on baseUrl change", async () => {
    const prevEnv = { ...process.env };
    try {
      process.env.DATABASE_URL =
        "postgresql://postgres:postgres@localhost:5432/ai_marketing_os";
      process.env.BETTER_AUTH_SECRET =
        "test-secret-with-at-least-32-characters-123456";
      process.env.BETTER_AUTH_URL = "http://localhost:3000";
      process.env.ENCRYPTION_MASTER_KEY = TEST_MASTER_KEY;

      const findProviderWithSecret = vi
        .fn()
        .mockResolvedValueOnce(null) // SSRF test
        .mockResolvedValueOnce({
          id: "prov-existing",
          baseUrl: null,
          encryptedApiKey: "v1:existing",
        }) // baseUrl change without re-providing apiKey -> blocked
        .mockResolvedValueOnce(null); // valid save

      const upsertProvider = vi.fn().mockImplementation(async (params) => ({
        id: "prov-1",
        workspaceId: params.workspaceId,
        provider: params.provider,
        displayName: params.displayName,
        hasApiKey: Boolean(params.encryptedApiKey),
        keyHint: params.keyHint,
        baseUrl: params.baseUrl,
        defaultModel: params.defaultModel,
        status: params.status,
        lastCheckedAt: null,
        updatedAt: new Date(),
      }));
      const audit = vi.fn().mockResolvedValue(undefined);

      const service = new AgentService(
        {
          findProviderWithSecret,
          upsertProvider,
        } as unknown as AgentRepository,
        undefined,
        undefined,
        audit,
      );

      // SSRF baseUrl blocked
      await expect(
        service.upsertProvider(
          adminActor,
          "ws-1",
          {
            provider: "openai",
            displayName: "OpenAI",
            apiKey: "sk-live-secret-1234567890",
            baseUrl: "http://169.254.169.254/latest/meta-data",
            defaultModel: "gpt-4o-mini",
            status: "active",
          },
          "corr-ssrf",
        ),
      ).rejects.toThrow(ValidationError);

      // Changing baseUrl without supplying new apiKey -> blocked to stop exfiltration of stored key
      await expect(
        service.upsertProvider(
          adminActor,
          "ws-1",
          {
            provider: "openai",
            displayName: "OpenAI",
            baseUrl: "https://attacker.example.com/v1",
            defaultModel: "gpt-4o-mini",
            status: "active",
          },
          "corr-exfil",
        ),
      ).rejects.toThrow(ValidationError);

      // Valid key encrypted & never leaked
      const saved = await service.upsertProvider(
        adminActor,
        "ws-1",
        {
          provider: "openai",
          displayName: "OpenAI",
          apiKey: "sk-live-secret-1234567890",
          baseUrl: null,
          defaultModel: "gpt-4o-mini",
          status: "active",
        },
        "corr-ok",
      );

      expect(saved.hasApiKey).toBe(true);
      expect(saved.keyHint).toBe("sk-l…7890");
      expect(JSON.stringify(saved)).not.toContain("sk-live-secret-1234567890");
      expect(JSON.stringify(audit.mock.calls[0])).not.toContain(
        "sk-live-secret-1234567890",
      );

      const persisted = upsertProvider.mock.calls[0]?.[0];
      expect(persisted.encryptedApiKey).toMatch(/^v1:/);
      expect(decryptSecret(persisted.encryptedApiKey, TEST_MASTER_KEY)).toBe(
        "sk-live-secret-1234567890",
      );
    } finally {
      process.env = prevEnv;
    }
  });

  it("rejects wildcard/privileged permissions on agent creation schema", () => {
    const withWildcard = createAgentSchema.safeParse({
      name: "Escalated Agent",
      systemPrompt: "System prompt with sufficient length for validation.",
      permissions: ["*"],
    });
    expect(withWildcard.success).toBe(false);

    const withDelete = createAgentSchema.safeParse({
      name: "Destructive Agent",
      systemPrompt: "System prompt with sufficient length for validation.",
      permissions: ["workspace:delete"],
    });
    expect(withDelete.success).toBe(false);
  });

  it("blocks non-managers and service accounts from overriding provider/model at runtime", async () => {
    const service = new AgentService(
      {} as unknown as AgentRepository,
      undefined,
      () => new MockAIProvider(),
      vi.fn(),
    );

    // Editor without `agents:manage` trying to switch to expensive model -> 403
    await expect(
      service.executeAgent({
        actor: adminActor,
        actorPermissions: ["agents:execute", "workspace:read"],
        workspaceId: "ws-1",
        agentId: "agent-1",
        input: {
          input: { prompt: "Test" },
          overrideProvider: "openai",
          overrideModelName: "gpt-4o",
        },
        correlationId: "corr-override-editor",
      }),
    ).rejects.toThrow(ForbiddenError);

    // Service account trying to override model -> 403
    await expect(
      service.executeAgent({
        actor: serviceActor,
        actorPermissions: ["agents:execute", "workspace:read"],
        workspaceId: "ws-1",
        agentId: "agent-1",
        input: {
          input: { prompt: "Test" },
          overrideModelName: "gpt-4o",
        },
        correlationId: "corr-override-service",
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("redacts secrets in stored execution payloads and executes specific prompt versions", async () => {
    const saveExecutionWithSteps = vi
      .fn()
      .mockImplementation(async (params) => ({
        id: "exec-1",
        ...params,
        createdAt: new Date(),
      }));
    const audit = vi.fn().mockResolvedValue(undefined);

    const fakeRepo = {
      findAgentById: vi.fn().mockResolvedValue({
        id: "agent-1",
        workspaceId: "ws-1",
        name: "Content Strategist",
        slug: "content-strategist",
        role: "Strategist",
        objective: "Generate leads",
        activePromptVersion: 2,
        modelProvider: "mock",
        modelName: "mock-marketing-v1",
        modelParams: { temperature: 0.4, maxOutputTokens: 1024 },
        inputSchemaKey: "general_marketing_v1",
        outputSchemaKey: "general_marketing_v1",
        allowedTools: ["workspace_context_reader"],
        permissions: ["agents:execute", "workspace:read"],
        maxExecutionTimeMs: 10_000,
        maxTokenBudget: 5_000,
        maxCostBudgetUsd: 0.25,
        status: "active",
      }),
      findPromptVersion: vi.fn().mockResolvedValue({
        id: "p-v2",
        version: 2,
        systemPrompt: "Prompt phiên bản 2 tập trung chuyển đổi B2B.",
        isActive: true,
      }),
      saveExecutionWithSteps,
    } as unknown as AgentRepository;

    const service = new AgentService(
      fakeRepo,
      undefined,
      () => new MockAIProvider(),
      audit,
      null,
      null,
    );

    const res = await service.executeAgent({
      actor: adminActor,
      actorPermissions: ["agents:execute", "workspace:read"],
      workspaceId: "ws-1",
      workspaceName: "Demo",
      workspaceTimezone: "Asia/Ho_Chi_Minh",
      agentId: "agent-1",
      input: {
        input: {
          prompt:
            "Phân tích với key sk-proj-SecretKeyValue1234567890 và Bearer eyJabc123",
          language: "vi",
        },
        context: "Google key AIzaSyB1234567890123456789012345",
        promptVersion: 2,
      },
      correlationId: "corr-exec-1",
    });

    expect(res.execution.status).toBe("completed");
    expect(res.execution.promptVersion).toBe(2);

    const saved = saveExecutionWithSteps.mock.calls[0]?.[0];
    expect(JSON.stringify(saved.inputPayload)).not.toContain(
      "SecretKeyValue1234567890",
    );
    expect(JSON.stringify(saved.inputPayload)).not.toContain("eyJabc123");
    expect(saved.contextSummary).not.toContain(
      "AIzaSyB1234567890123456789012345",
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "agent.executed",
        workspaceId: "ws-1",
        correlationId: "corr-exec-1",
      }),
    );
  });
});
