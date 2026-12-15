export type AgentSpecialtyProfile =
  | "strategy_qa"
  | "editorial_seo"
  | "creative_ideation"
  | "high_volume_crm";

export interface AgentSpecialtyMeta {
  profile: AgentSpecialtyProfile;
  label: string;
  shortHint: string;
  reason: string;
}

const STRATEGY_QA_SLUGS = new Set([
  "marketing-director",
  "content-critic",
  "quality-assurance",
  "market-researcher",
  "data-analyst",
  "growth-optimizer",
]);

const EDITORIAL_SEO_SLUGS = new Set([
  "website-manager",
  "seo-specialist",
  "content-writer",
  "copywriter",
  "facebook-manager",
  "tiktok-manager",
  "video-creator",
  "idea-generator",
  "xianxia-fairy",
]);

const CREATIVE_IDEATION_SLUGS = new Set([
  "visual-designer",
  "thumbnail-designer",
  "trend-hunter",
]);

const HIGH_VOLUME_CRM_SLUGS = new Set([
  "sales-assistant",
  "customer-care",
  "lead-generation",
]);

export function getAgentSpecialtyMeta(slug: string): AgentSpecialtyMeta {
  if (STRATEGY_QA_SLUGS.has(slug)) {
    return {
      profile: "strategy_qa",
      label: "🧠 Chiến lược, Nghiên cứu & QA",
      shortHint: "Ưu tiên Pro #1 → Flash #2 (tư duy đa bước & chấm điểm chặt)",
      reason:
        "Ưu tiên bản Pro cho tư duy chiến lược, điều phối đa AI, phân tích dữ liệu sâu & chấm Quality Gate nghiêm ngặt; bản Flash làm dự phòng cân bằng.",
    };
  }
  if (EDITORIAL_SEO_SLUGS.has(slug)) {
    return {
      profile: "editorial_seo",
      label: "✍️ Viết SEO, Copywriting & Kịch bản",
      shortHint: "Ưu tiên Flash #1 → Pro #2 (bài dài 1.500+ từ, hành văn tự nhiên)",
      reason:
        "Ưu tiên bản Flash/Pro để viết bài SEO chuyên sâu 1.500+ từ, cấu trúc Heading/Bảng/FAQ mượt mà và bám sát Hồ sơ doanh nghiệp (tránh bài mỏng của bản Lite).",
    };
  }
  if (CREATIVE_IDEATION_SLUGS.has(slug)) {
    return {
      profile: "creative_ideation",
      label: "🎨 Thiết kế Visual, Trend & Ý tưởng",
      shortHint: "Ưu tiên Flash #1 → Flash-Lite mới #2 (sáng tạo nhanh, giàu ý tưởng)",
      reason:
        "Ưu tiên bản Flash cân bằng sáng tạo & tốc độ cho việc lên concept hình ảnh, bắt trend đa ngành và đề xuất ý tưởng đột phá.",
    };
  }
  if (HIGH_VOLUME_CRM_SLUGS.has(slug)) {
    return {
      profile: "high_volume_crm",
      label: "⚡ Sales, CSKH & Lọc Lead tần suất cao",
      shortHint: "Ưu tiên Flash-Lite #1 (500 lượt/ngày, phản hồi <2s) → Flash #2",
      reason:
        "Ưu tiên Flash-Lite (hạn mức 500 lượt/ngày, tốc độ cao) để trả lời khách hàng & chấm điểm Lead liên tục không bị hết lượt giữa chừng.",
    };
  }
  return {
    profile: "editorial_seo",
    label: "🤖 Thực thi chuyên môn",
    shortHint: "Ưu tiên Flash #1 → Pro #2",
    reason: "Ưu tiên bản Flash cân bằng tốc độ, độ chính xác và chi phí.",
  };
}

export interface RankableModelOption {
  id: string;
  tier?: "lite" | "flash" | "pro";
  usedToday?: number;
  dailyLimit?: number;
}

function isLowSuitabilityModel(id: string): boolean {
  return /(?:^gemma-|learnlm|embedding|imagen|veo|tts|audio|lyria|aqa|robotics|computer-use|deep-research|-image|gemini-1\.5|gemini-1\.0|gemini-2\.0-flash-exp)/i.test(
    id,
  );
}

export function scoreModelForAgentRole(params: {
  agentSlug: string;
  provider: string;
  model: RankableModelOption;
}): number {
  const id = params.model.id.toLowerCase().trim();
  const provider = params.provider.toLowerCase();
  const { profile } = getAgentSpecialtyMeta(params.agentSlug);

  const exhausted =
    typeof params.model.usedToday === "number" &&
    typeof params.model.dailyLimit === "number" &&
    params.model.usedToday >= params.model.dailyLimit;

  let score = exhausted ? -1000 : 0;

  if (isLowSuitabilityModel(id)) {
    score -= 250;
  }
  // Slight penalty for legacy 2.0 vs modern 2.5 / 3.x models
  if (id.startsWith("gemini-2.0")) {
    score -= 25;
  }

  if (provider === "gemini") {
    const isLite = id.includes("lite");
    const isPro = id.includes("pro") && !isLite;
    const isFlash = id.includes("flash") && !isLite;

    if (profile === "strategy_qa") {
      if (id === "gemini-2.5-pro") score += 110;
      else if (id.startsWith("gemini-3.1-pro") || id.startsWith("gemini-3-pro"))
        score += 106;
      else if (id === "gemini-pro-latest") score += 102;
      else if (isPro) score += 96;
      else if (id === "gemini-2.5-flash") score += 92;
      else if (isFlash && (id.startsWith("gemini-3-flash") || id.startsWith("gemini-3.1-flash")))
        score += 88;
      else if (id === "gemini-flash-latest") score += 84;
      else if (isFlash) score += 78;
      else if (id === "gemini-2.5-flash-lite") score += 62;
      else if (id.startsWith("gemini-3.5-flash-lite") || id.startsWith("gemini-3.1-flash-lite"))
        score += 60;
      else if (isLite) score += 52;
    } else if (profile === "editorial_seo") {
      if (id === "gemini-2.5-flash") score += 110;
      else if (isFlash && (id.startsWith("gemini-3-flash") || id.startsWith("gemini-3.1-flash")))
        score += 105;
      else if (id === "gemini-flash-latest") score += 100;
      else if (id === "gemini-2.5-pro") score += 96;
      else if (id.startsWith("gemini-3.1-pro") || id.startsWith("gemini-3-pro"))
        score += 93;
      else if (isFlash) score += 86;
      else if (isPro) score += 82;
      else if (id === "gemini-2.5-flash-lite") score += 60;
      else if (id.startsWith("gemini-3.5-flash-lite") || id.startsWith("gemini-3.1-flash-lite"))
        score += 58;
      else if (isLite) score += 48;
    } else if (profile === "creative_ideation") {
      if (id === "gemini-2.5-flash") score += 110;
      else if (isFlash && (id.startsWith("gemini-3-flash") || id.startsWith("gemini-3.1-flash")))
        score += 106;
      else if (id === "gemini-flash-latest") score += 100;
      else if (id.startsWith("gemini-3.5-flash-lite") || id.startsWith("gemini-3.1-flash-lite"))
        score += 92;
      else if (id === "gemini-2.5-flash-lite") score += 88;
      else if (id === "gemini-2.5-pro") score += 84;
      else if (isFlash) score += 80;
      else if (isLite) score += 72;
      else if (isPro) score += 70;
    } else {
      // high_volume_crm: prioritize high-quota, ultra-fast Flash-Lite first
      if (id.startsWith("gemini-3.5-flash-lite") || id.startsWith("gemini-3.1-flash-lite"))
        score += 110;
      else if (id === "gemini-2.5-flash-lite") score += 106;
      else if (id === "gemini-flash-lite-latest") score += 102;
      else if (isLite) score += 94;
      else if (id === "gemini-2.5-flash") score += 82;
      else if (id === "gemini-flash-latest") score += 78;
      else if (isFlash) score += 72;
      else if (isPro) score += 55;
    }
  } else if (provider === "openai") {
    const isMini = id.includes("mini") || id.includes("nano");
    if (profile === "high_volume_crm") {
      if (id === "gpt-4o-mini" || id === "gpt-4.1-mini") score += 110;
      else if (isMini) score += 100;
      else if (id === "gpt-4o" || id === "gpt-4.1") score += 82;
      else score += 70;
    } else if (profile === "strategy_qa") {
      if (id.startsWith("gpt-5") || id === "gpt-4.1" || id === "gpt-4o")
        score += 110;
      else if (id.startsWith("o3") || id.startsWith("o4")) score += 102;
      else if (!isMini) score += 90;
      else score += 72;
    } else {
      if (id === "gpt-4o" || id === "gpt-4.1") score += 110;
      else if (id.startsWith("gpt-5")) score += 104;
      else if (!isMini) score += 88;
      else score += 74;
    }
  } else if (provider === "anthropic") {
    const isHaiku = id.includes("haiku");
    const isSonnet = id.includes("sonnet");
    const isOpus = id.includes("opus");
    if (profile === "high_volume_crm") {
      score += isHaiku ? 110 : isSonnet ? 85 : 65;
    } else if (profile === "strategy_qa") {
      score += isOpus ? 110 : isSonnet ? 105 : 72;
    } else {
      score += isSonnet ? 110 : isOpus ? 95 : 75;
    }
  }

  return score;
}

export function rankModelsForAgentRole<T extends RankableModelOption>(params: {
  agentSlug: string;
  provider: string;
  models: readonly T[];
}): T[] {
  return [...params.models].sort(
    (a, b) =>
      scoreModelForAgentRole({
        agentSlug: params.agentSlug,
        provider: params.provider,
        model: b,
      }) -
      scoreModelForAgentRole({
        agentSlug: params.agentSlug,
        provider: params.provider,
        model: a,
      }),
  );
}
