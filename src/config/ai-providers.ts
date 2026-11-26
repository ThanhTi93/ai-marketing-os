export type AIProviderName = "openai" | "gemini" | "anthropic" | "mock";

export const SUPPORTED_AI_PROVIDERS: readonly {
  provider: AIProviderName;
  label: string;
  defaultModel: string;
  requiresApiKey: boolean;
}[] = [
  {
    provider: "mock",
    label: "Mock AI Provider (Kiểm thử / Offline - $0)",
    defaultModel: "mock-marketing-v1",
    requiresApiKey: false,
  },
  {
    provider: "openai",
    label: "OpenAI",
    defaultModel: "gpt-4o-mini",
    requiresApiKey: true,
  },
  {
    provider: "gemini",
    label: "Google Gemini",
    defaultModel: "gemini-2.5-flash",
    requiresApiKey: true,
  },
  {
    provider: "anthropic",
    label: "Anthropic Claude",
    defaultModel: "claude-3-5-haiku-latest",
    requiresApiKey: true,
  },
] as const;
