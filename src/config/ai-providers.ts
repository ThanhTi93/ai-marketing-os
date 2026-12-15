export type AIProviderName = "openai" | "gemini" | "anthropic" | "mock";
export type RealAIProviderName = Exclude<AIProviderName, "mock">;

export const SUPPORTED_AI_PROVIDERS: readonly {
  provider: AIProviderName;
  label: string;
  defaultModel: string;
  requiresApiKey: boolean;
  envVarName?: "OPENAI_API_KEY" | "GOOGLE_GENERATIVE_AI_API_KEY" | "ANTHROPIC_API_KEY";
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
    envVarName: "OPENAI_API_KEY",
  },
  {
    provider: "gemini",
    label: "Google Gemini",
    defaultModel: "gemini-flash-latest",
    requiresApiKey: true,
    envVarName: "GOOGLE_GENERATIVE_AI_API_KEY",
  },
  {
    provider: "anthropic",
    label: "Anthropic Claude",
    defaultModel: "claude-3-5-haiku-latest",
    requiresApiKey: true,
    envVarName: "ANTHROPIC_API_KEY",
  },
] as const;

export interface RecommendedAiSpec {
  provider: RealAIProviderName;
  providerName: string;
  modelName: string;
  envVarName: "OPENAI_API_KEY" | "GOOGLE_GENERATIVE_AI_API_KEY" | "ANTHROPIC_API_KEY";
  reason: string;
}

const AGENT_AI_RECOMMENDATIONS: Record<string, RecommendedAiSpec> = {
  "marketing-director": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-sonnet-latest",
    envVarName: "ANTHROPIC_API_KEY",
    reason:
      "Tư duy chiến lược sâu, lập kế hoạch đa kênh mạch lạc và bám sát mục tiêu.",
  },
  "content-writer": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-sonnet-latest",
    envVarName: "ANTHROPIC_API_KEY",
    reason:
      "Viết tiếng Việt tự nhiên, giữ đúng giọng văn thương hiệu (Brand Voice).",
  },
  copywriter: {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-sonnet-latest",
    envVarName: "ANTHROPIC_API_KEY",
    reason:
      "Sáng tạo hook, tiêu đề chuyển đổi cao và xử lý tâm lý khách hàng tinh tế.",
  },
  "content-critic": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-haiku-latest",
    envVarName: "ANTHROPIC_API_KEY",
    reason:
      "Phản biện logic sắc bén, phát hiện lỗi diễn đạt và lỗ hổng lập luận nhanh.",
  },
  "quality-assurance": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-haiku-latest",
    envVarName: "ANTHROPIC_API_KEY",
    reason:
      "Chấm điểm rubric 100 điểm chặt chẽ, nhất quán và tuân thủ tiêu chí QA.",
  },
  "market-researcher": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    envVarName: "GOOGLE_GENERATIVE_AI_API_KEY",
    reason:
      "Cửa sổ ngữ cảnh lớn, tổng hợp tài liệu thị trường & đối thủ nhanh, tiết kiệm.",
  },
  "trend-hunter": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    envVarName: "GOOGLE_GENERATIVE_AI_API_KEY",
    reason:
      "Bắt nhịp xu hướng nội dung nhanh, phân loại độ phù hợp thương hiệu hiệu quả.",
  },
  "seo-specialist": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    envVarName: "GOOGLE_GENERATIVE_AI_API_KEY",
    reason:
      "Xây dựng Topic Cluster, Search Intent và Content Brief SEO dài rất mượt.",
  },
  "data-analyst": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    envVarName: "GOOGLE_GENERATIVE_AI_API_KEY",
    reason: "Đọc bảng số liệu đa kênh lớn và tóm tắt nguyên nhân gốc rõ ràng.",
  },
  "growth-optimizer": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    envVarName: "GOOGLE_GENERATIVE_AI_API_KEY",
    reason:
      "Phân tích phễu chuyển đổi và đề xuất thử nghiệm tăng trưởng A/B thực tế.",
  },
  "idea-generator": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Sinh hàng loạt ý tưởng đa dạng, trả JSON chuẩn xác và chống trùng lặp tốt.",
  },
  "video-creator": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Viết kịch bản storyboard từng cảnh, hook 3 giây đầu và on-screen text gọn.",
  },
  "facebook-manager": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Tối ưu bài đăng tương tác Facebook, gọi tool linh hoạt với chi phí thấp.",
  },
  "tiktok-manager": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Chuyên kịch bản video ngắn, hashtag xu hướng và CTA thu lead TikTok.",
  },
  "website-manager": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason: "Chuẩn hóa cấu trúc bài blog/landing page và đồng bộ CMS ổn định.",
  },
  "lead-generation": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Chấm điểm lead 0-100 và phân loại HOT/WARM/COLD theo JSON cực ổn định.",
  },
  "sales-assistant": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Phản hồi nhanh, hỗ trợ tool calling tra bảng giá & gợi ý xử lý từ chối.",
  },
  "customer-care": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Tra cứu FAQ Kho Tri Thức nhanh, lịch sự và phát hiện bàn giao con người tốt.",
  },
};

export function getRecommendedAiForAgent(
  slug: string,
  department: string,
): RecommendedAiSpec {
  const exact = AGENT_AI_RECOMMENDATIONS[slug];
  if (exact) return exact;

  const dept = department.toLowerCase();
  if (
    dept.includes("intelligence") ||
    dept.includes("seo") ||
    dept.includes("analytics")
  ) {
    return {
      provider: "gemini",
      providerName: "Google Gemini",
      modelName: "gemini-flash-latest",
      envVarName: "GOOGLE_GENERATIVE_AI_API_KEY",
      reason:
        "Mạnh về tổng hợp dữ liệu lớn, nghiên cứu và phân tích tối ưu chi phí.",
    };
  }
  if (dept.includes("strategy") || dept.includes("governance")) {
    return {
      provider: "anthropic",
      providerName: "Anthropic Claude",
      modelName: "claude-3-5-sonnet-latest",
      envVarName: "ANTHROPIC_API_KEY",
      reason:
        "Sắc bén trong lập kế hoạch chiến lược, viết lách và phản biện chất lượng.",
    };
  }
  return {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    envVarName: "OPENAI_API_KEY",
    reason:
      "Cân bằng tốc độ, chi phí và khả năng gọi công cụ (tool calling) ổn định.",
  };
}

export interface EnvAiKeys {
  OPENAI_API_KEY?: string;
  GOOGLE_GENERATIVE_AI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
}

export function getEnvApiKeyForProvider(
  provider: AIProviderName,
  env: EnvAiKeys,
): string | null {
  if (provider === "openai") return env.OPENAI_API_KEY?.trim() || null;
  if (provider === "gemini") {
    return env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || null;
  }
  if (provider === "anthropic") return env.ANTHROPIC_API_KEY?.trim() || null;
  return null;
}

export function listConfiguredEnvProviders(env: EnvAiKeys): RealAIProviderName[] {
  const result: RealAIProviderName[] = [];
  if (env.OPENAI_API_KEY?.trim()) result.push("openai");
  if (env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) result.push("gemini");
  if (env.ANTHROPIC_API_KEY?.trim()) result.push("anthropic");
  return result;
}

/**
 * Resolves the best real AI provider from `.env` for an agent currently on `mock`:
 * 1. Prefer the agent's exact recommended provider if its key exists in `.env`.
 * 2. Otherwise fallback to any available real provider key in `.env` (gemini -> openai -> anthropic).
 * 3. Returns null if no keys exist in `.env` (stays safely on `mock`).
 */
export function resolveEnvAutoRouteForAgent(
  slug: string,
  department: string,
  env: EnvAiKeys,
): { provider: RealAIProviderName; modelName: string; apiKey: string } | null {
  const recommended = getRecommendedAiForAgent(slug, department);
  const recKey = getEnvApiKeyForProvider(recommended.provider, env);
  if (recKey) {
    return {
      provider: recommended.provider,
      modelName: recommended.modelName,
      apiKey: recKey,
    };
  }

  const fallbackOrder: RealAIProviderName[] = ["gemini", "openai", "anthropic"];
  for (const candidate of fallbackOrder) {
    const key = getEnvApiKeyForProvider(candidate, env);
    if (key) {
      const meta = SUPPORTED_AI_PROVIDERS.find((p) => p.provider === candidate);
      return {
        provider: candidate,
        modelName: meta?.defaultModel ?? "gpt-4o-mini",
        apiKey: key,
      };
    }
  }
  return null;
}
