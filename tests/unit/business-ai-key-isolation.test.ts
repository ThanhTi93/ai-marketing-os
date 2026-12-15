import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "@/core/security/encryption";
import { getEnv } from "@/lib/env";
import type { AgentRepository } from "@/modules/agents/repository";
import { AgentService } from "@/modules/agents/service";
import { createWorkspaceSchema } from "@/modules/workspaces/schemas";
import type { UserActor } from "@/types/auth";

const actor: UserActor = {
  type: "user",
  userId: "user-owner",
  email: "owner@example.com",
  name: "Owner",
  ipAddress: "127.0.0.1",
};

describe("Multi-Business AI API Key Isolation & Priority", () => {
  beforeEach(() => {
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@localhost:5432/test_db";
    process.env.BETTER_AUTH_SECRET =
      "test-better-auth-secret-at-least-32-chars-long";
    process.env.ENCRYPTION_MASTER_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("validates createWorkspaceSchema with optional industry, websiteUrl, and per-business aiProvider", () => {
    const parsed = createWorkspaceSchema.parse({
      name: "Nha Khoa Ánh Dương",
      industry: "Nha khoa thẩm mỹ",
      websiteUrl: "https://nhakhoaanhduong.vn",
      aiProvider: {
        provider: "openai",
        apiKey: "sk-proj-business-b-secret-key",
        defaultModel: "gpt-4o-mini",
      },
    });
    expect(parsed.name).toBe("Nha Khoa Ánh Dương");
    expect(parsed.industry).toBe("Nha khoa thẩm mỹ");
    expect(parsed.aiProvider?.provider).toBe("openai");
  });

  it("prioritizes each business's own encrypted AI API key independently", async () => {
    const env = getEnv();
    const keyBizA = "AIzaSy-Business-A-Key-123456";
    const keyBizB = "sk-proj-Business-B-Key-987654";

    const encBizA = encryptSecret(keyBizA, env.ENCRYPTION_MASTER_KEY);
    const encBizB = encryptSecret(keyBizB, env.ENCRYPTION_MASTER_KEY);

    const capturedProviderCalls: Array<{
      provider: string;
      apiKey: string | null;
    }> = [];

    const makeMockRepo = (workspaceId: string) =>
      ({
        findAgentById: vi.fn().mockResolvedValue({
          id: `agent-${workspaceId}`,
          workspaceId,
          slug: "facebook-manager",
          name: "AI Facebook Manager",
          department: "Channels",
          role: "Quản lý Facebook",
          status: "active",
          modelProvider: "mock",
          modelName: "mock-marketing-v1",
          activePromptVersion: 1,
          allowedTools: [],
          knowledgeSourceIds: [],
          maxTokenBudget: 4000,
          maxCostBudgetUsd: 0.2,
          outputSchemaKey: "general_marketing_v1",
        }),
        findPromptVersion: vi.fn().mockResolvedValue({
          version: 1,
          systemPrompt: "You are a helpful marketing agent.",
        }),
        listActiveProvidersWithSecrets: vi.fn().mockResolvedValue(
          workspaceId === "biz-a"
            ? [
                {
                  id: "prov-a",
                  workspaceId: "biz-a",
                  provider: "gemini",
                  displayName: "Gemini DN A",
                  encryptedApiKey: encBizA,
                  keyHint: "AIza…3456",
                  baseUrl: null,
                  defaultModel: "gemini-2.5-flash",
                  status: "active",
                  updatedAt: new Date(),
                },
              ]
            : [
                {
                  id: "prov-b",
                  workspaceId: "biz-b",
                  provider: "openai",
                  displayName: "OpenAI DN B",
                  encryptedApiKey: encBizB,
                  keyHint: "sk-p…7654",
                  baseUrl: null,
                  defaultModel: "gpt-4o-mini",
                  status: "active",
                  updatedAt: new Date(),
                },
              ],
        ),
        findProviderWithSecret: vi.fn().mockResolvedValue(null),
        saveExecutionWithSteps: vi.fn().mockResolvedValue({
          id: "exec-1",
          status: "completed",
        }),
      }) as unknown as AgentRepository;

    const fakeProviderFactory = (opts: {
      provider: string;
      apiKey: string | null;
      baseUrl?: string | null;
    }) => {
      capturedProviderCalls.push({
        provider: opts.provider,
        apiKey: opts.apiKey,
      });
      return {
        providerName: opts.provider as "gemini" | "openai",
        generateStructured: vi.fn().mockResolvedValue({
          rawText: JSON.stringify({
            decisionSummary: "OK",
            recommendations: [
              { title: "Test", action: "Do it", priority: "high" },
            ],
            nextSteps: ["Done"],
          }),
          promptTokens: 50,
          completionTokens: 50,
          totalTokens: 100,
          estimatedCostUsd: 0.001,
        }),
      };
    };

    const fakeExecutor = {
      execute: vi.fn().mockResolvedValue({
        status: "completed",
        outputPayload: {
          decisionSummary: "OK",
          recommendations: [
            { title: "Test", action: "Do it", priority: "high" },
          ],
          nextSteps: ["Done"],
        },
        decisionSummary: "OK",
        errorMessage: null,
        usage: {
          promptTokens: 50,
          completionTokens: 50,
          totalTokens: 100,
          estimatedCostUsd: 0.001,
        },
        durationMs: 120,
        steps: [],
      }),
    };

    const serviceA = new AgentService(
      makeMockRepo("biz-a"),
      fakeExecutor as never,
      fakeProviderFactory as never,
      vi.fn().mockResolvedValue(undefined),
      null,
      null,
    );
    const serviceB = new AgentService(
      makeMockRepo("biz-b"),
      fakeExecutor as never,
      fakeProviderFactory as never,
      vi.fn().mockResolvedValue(undefined),
      null,
      null,
    );

    await serviceA.executeAgent({
      actor,
      actorPermissions: ["agents:execute", "agents:read"],
      workspaceId: "biz-a",
      agentId: "agent-biz-a",
      input: { input: { task: "Viết bài cho DN A" } },
      correlationId: "corr-a",
    });

    await serviceB.executeAgent({
      actor,
      actorPermissions: ["agents:execute", "agents:read"],
      workspaceId: "biz-b",
      agentId: "agent-biz-b",
      input: { input: { task: "Viết bài cho DN B" } },
      correlationId: "corr-b",
    });

    expect(capturedProviderCalls).toEqual([
      { provider: "gemini", apiKey: keyBizA },
      { provider: "openai", apiKey: keyBizB },
    ]);
  });
});
