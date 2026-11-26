import type { AIProviderName } from "./types";

interface ModelRatePerMillionTokens {
  inputUsd: number;
  outputUsd: number;
}

const MODEL_PRICING_TABLE: Record<string, ModelRatePerMillionTokens> = {
  // Mock provider is always zero cost
  "mock:mock-marketing-v1": { inputUsd: 0, outputUsd: 0 },
  // OpenAI reference pricing (USD / 1M tokens)
  "openai:gpt-4o-mini": { inputUsd: 0.15, outputUsd: 0.6 },
  "openai:gpt-4o": { inputUsd: 2.5, outputUsd: 10.0 },
  "openai:gpt-4.1-mini": { inputUsd: 0.4, outputUsd: 1.6 },
  "openai:gpt-4.1": { inputUsd: 2.0, outputUsd: 8.0 },
  // Google Gemini reference pricing
  "gemini:gemini-2.5-flash": { inputUsd: 0.15, outputUsd: 0.6 },
  "gemini:gemini-2.5-pro": { inputUsd: 1.25, outputUsd: 10.0 },
  "gemini:gemini-2.0-flash": { inputUsd: 0.1, outputUsd: 0.4 },
  // Anthropic Claude reference pricing
  "anthropic:claude-3-5-haiku-latest": { inputUsd: 0.8, outputUsd: 4.0 },
  "anthropic:claude-3-7-sonnet-latest": { inputUsd: 3.0, outputUsd: 15.0 },
  "anthropic:claude-sonnet-4-20250514": { inputUsd: 3.0, outputUsd: 15.0 },
};

// Conservative high fallback pricing for unlisted models so budget caps cannot be bypassed
const PROVIDER_FALLBACK_PRICING: Record<AIProviderName, ModelRatePerMillionTokens> = {
  mock: { inputUsd: 0, outputUsd: 0 },
  openai: { inputUsd: 10.0, outputUsd: 30.0 },
  gemini: { inputUsd: 5.0, outputUsd: 20.0 },
  anthropic: { inputUsd: 15.0, outputUsd: 75.0 },
};

export function estimateCostUsd(
  provider: AIProviderName,
  modelName: string,
  promptTokens: number,
  completionTokens: number,
): number {
  if (provider === "mock") {
    return 0;
  }
  const key = `${provider}:${modelName.toLowerCase()}`;
  const rate =
    MODEL_PRICING_TABLE[key] ?? PROVIDER_FALLBACK_PRICING[provider];

  const inputCost = (Math.max(0, promptTokens) / 1_000_000) * rate.inputUsd;
  const outputCost =
    (Math.max(0, completionTokens) / 1_000_000) * rate.outputUsd;
  return Number((inputCost + outputCost).toFixed(6));
}
