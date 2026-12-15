import { describe, expect, it } from "vitest";
import {
  getEnvApiKeyForProvider,
  getRecommendedAiForAgent,
  listConfiguredEnvProviders,
  resolveEnvAutoRouteForAgent,
} from "@/config/ai-providers";

describe("AI Provider .env Fallback & Smart Auto-Routing", () => {
  it("maps each marketing agent role to its recommended AI provider and env var", () => {
    expect(
      getRecommendedAiForAgent("content-writer", "Production").provider,
    ).toBe("anthropic");
    expect(
      getRecommendedAiForAgent("seo-specialist", "SEO").provider,
    ).toBe("gemini");
    expect(
      getRecommendedAiForAgent("sales-assistant", "Sales/CRM").provider,
    ).toBe("openai");
  });

  it("auto-routes to the exact recommended provider when its .env key is present", () => {
    const env = {
      OPENAI_API_KEY: "sk-openai-test",
      GOOGLE_GENERATIVE_AI_API_KEY: "AIza-gemini-test",
      ANTHROPIC_API_KEY: "sk-ant-claude-test",
    };

    expect(listConfiguredEnvProviders(env)).toEqual([
      "openai",
      "gemini",
      "anthropic",
    ]);

    const writerRoute = resolveEnvAutoRouteForAgent(
      "content-writer",
      "Production",
      env,
    );
    expect(writerRoute?.provider).toBe("anthropic");
    expect(writerRoute?.apiKey).toBe("sk-ant-claude-test");

    const seoRoute = resolveEnvAutoRouteForAgent("seo-specialist", "SEO", env);
    expect(seoRoute?.provider).toBe("gemini");
    expect(seoRoute?.apiKey).toBe("AIza-gemini-test");
  });

  it("falls back cleanly to any available single .env key and returns null when empty", () => {
    const onlyGemini = { GOOGLE_GENERATIVE_AI_API_KEY: "AIza-only" };
    const fallback = resolveEnvAutoRouteForAgent(
      "sales-assistant",
      "Sales/CRM",
      onlyGemini,
    );
    expect(fallback?.provider).toBe("gemini");
    expect(fallback?.modelName).toBe("gemini-flash-latest");

    expect(resolveEnvAutoRouteForAgent("sales-assistant", "Sales/CRM", {})).toBeNull();
    expect(getEnvApiKeyForProvider("mock", onlyGemini)).toBeNull();
  });
});
