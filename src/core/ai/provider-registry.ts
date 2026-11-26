import "server-only";
import { ValidationError } from "@/core/errors/app-error";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";
import { AnthropicProvider } from "./providers/anthropic-provider";
import { GeminiProvider } from "./providers/gemini-provider";
import { MockAIProvider } from "./providers/mock-provider";
import { OpenAIProvider } from "./providers/openai-provider";
import type { AIModelProvider, AIProviderName } from "./types";

export interface ProviderResolveInput {
  provider: AIProviderName;
  apiKey?: string | null;
  baseUrl?: string | null;
}

export function resolveEnvFallbackApiKey(
  provider: AIProviderName,
): string | null {
  switch (provider) {
    case "openai":
      return process.env.OPENAI_API_KEY?.trim() || null;
    case "gemini":
      return process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || null;
    case "anthropic":
      return process.env.ANTHROPIC_API_KEY?.trim() || null;
    case "mock":
      return null;
  }
}

export function assertSafeAIProviderBaseUrl(rawUrl: string): string {
  const parsed = assertSafeOutboundUrl(rawUrl.trim());
  if (parsed.protocol !== "https:") {
    throw new ValidationError(
      "Custom Base URL của AI Provider bắt buộc sử dụng giao thức HTTPS để bảo vệ API Key.",
    );
  }
  return parsed.toString();
}

export function createAIModelProvider(
  input: ProviderResolveInput,
): AIModelProvider {
  if (input.provider === "mock") {
    return new MockAIProvider();
  }

  let safeBaseUrl: string | undefined;
  const hasCustomBaseUrl = Boolean(input.baseUrl && input.baseUrl.trim());
  if (hasCustomBaseUrl && input.baseUrl) {
    safeBaseUrl = assertSafeAIProviderBaseUrl(input.baseUrl);
  }

  // SECURITY: Never attach server-wide ENV API keys when a tenant supplies a custom baseUrl
  const effectiveKey = hasCustomBaseUrl
    ? input.apiKey?.trim() || null
    : input.apiKey?.trim() || resolveEnvFallbackApiKey(input.provider);

  if (!effectiveKey) {
    throw new ValidationError(
      hasCustomBaseUrl
        ? `Custom Base URL cho '${input.provider}' yêu cầu API Key riêng của Workspace (không dùng ENV hệ thống).`
        : `Nhà cung cấp AI '${input.provider}' chưa được cấu hình API Key trong Workspace hoặc biến môi trường. Hãy thêm API Key hoặc chọn 'mock' để chạy thử không tốn phí.`,
    );
  }

  switch (input.provider) {
    case "openai":
      return new OpenAIProvider(effectiveKey, safeBaseUrl);
    case "gemini":
      return new GeminiProvider(effectiveKey, safeBaseUrl);
    case "anthropic":
      return new AnthropicProvider(effectiveKey, safeBaseUrl);
  }
}
