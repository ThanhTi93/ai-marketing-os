"use client";

import * as React from "react";
import Image from "next/image";
import type { AIProviderName } from "@/config/ai-providers";

export interface RecommendedAiSpec {
  provider: Exclude<AIProviderName, "mock">;
  providerName: string;
  modelName: string;
  reason: string;
}

const AGENT_AI_RECOMMENDATIONS: Record<string, RecommendedAiSpec> = {
  "marketing-director": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-sonnet-latest",
    reason:
      "Tư duy chiến lược sâu, lập kế hoạch đa kênh mạch lạc và bám sát mục tiêu.",
  },
  "content-writer": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-sonnet-latest",
    reason:
      "Viết tiếng Việt tự nhiên, giữ đúng giọng văn thương hiệu (Brand Voice).",
  },
  copywriter: {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-sonnet-latest",
    reason:
      "Sáng tạo hook, tiêu đề chuyển đổi cao và xử lý tâm lý khách hàng tinh tế.",
  },
  "content-critic": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-haiku-latest",
    reason:
      "Phản biện logic sắc bén, phát hiện lỗi diễn đạt và lỗ hổng lập luận nhanh.",
  },
  "quality-assurance": {
    provider: "anthropic",
    providerName: "Anthropic Claude",
    modelName: "claude-3-5-haiku-latest",
    reason:
      "Chấm điểm rubric 100 điểm chặt chẽ, nhất quán và tuân thủ tiêu chí QA.",
  },
  "market-researcher": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    reason:
      "Cửa sổ ngữ cảnh lớn, tổng hợp tài liệu thị trường & đối thủ nhanh, tiết kiệm.",
  },
  "trend-hunter": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    reason:
      "Bắt nhịp xu hướng nội dung nhanh, phân loại độ phù hợp thương hiệu hiệu quả.",
  },
  "seo-specialist": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    reason:
      "Xây dựng Topic Cluster, Search Intent và Content Brief SEO dài rất mượt.",
  },
  "data-analyst": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    reason: "Đọc bảng số liệu đa kênh lớn và tóm tắt nguyên nhân gốc rõ ràng.",
  },
  "growth-optimizer": {
    provider: "gemini",
    providerName: "Google Gemini",
    modelName: "gemini-flash-latest",
    reason:
      "Phân tích phễu chuyển đổi và đề xuất thử nghiệm tăng trưởng A/B thực tế.",
  },
  "idea-generator": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason:
      "Sinh hàng loạt ý tưởng đa dạng, trả JSON chuẩn xác và chống trùng lặp tốt.",
  },
  "video-creator": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason:
      "Viết kịch bản storyboard từng cảnh, hook 3 giây đầu và on-screen text gọn.",
  },
  "facebook-manager": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason:
      "Tối ưu bài đăng tương tác Facebook, gọi tool linh hoạt với chi phí thấp.",
  },
  "tiktok-manager": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason:
      "Chuyên kịch bản video ngắn, hashtag xu hướng và CTA thu lead TikTok.",
  },
  "website-manager": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason: "Chuẩn hóa cấu trúc bài blog/landing page và đồng bộ CMS ổn định.",
  },
  "lead-generation": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason:
      "Chấm điểm lead 0-100 và phân loại HOT/WARM/COLD theo JSON cực ổn định.",
  },
  "sales-assistant": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason:
      "Phản hồi nhanh, hỗ trợ tool calling tra bảng giá & gợi ý xử lý từ chối.",
  },
  "customer-care": {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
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
      reason:
        "Mạnh về tổng hợp dữ liệu lớn, nghiên cứu và phân tích tối ưu chi phí.",
    };
  }
  if (dept.includes("strategy") || dept.includes("governance")) {
    return {
      provider: "anthropic",
      providerName: "Anthropic Claude",
      modelName: "claude-3-5-sonnet-latest",
      reason:
        "Sắc bén trong lập kế hoạch chiến lược, viết lách và phản biện chất lượng.",
    };
  }
  return {
    provider: "openai",
    providerName: "OpenAI",
    modelName: "gpt-4o-mini",
    reason:
      "Cân bằng tốc độ, chi phí và khả năng gọi công cụ (tool calling) ổn định.",
  };
}

export function AIProviderLogo({
  provider,
  className = "h-4 w-4",
}: {
  provider: string;
  className?: string;
}) {
  if (provider === "openai") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-label="OpenAI Logo"
      >
        <circle cx="12" cy="12" r="11" className="fill-emerald-600" />
        <path
          d="M12 5.5c1.7 0 3.1 1 3.7 2.4a3.9 3.9 0 0 1 2.7 3.7c0 1.4-.7 2.6-1.8 3.3a3.9 3.9 0 0 1-3.6 3.6c-1.4 0-2.6-.7-3.3-1.8a3.9 3.9 0 0 1-3.7-2.7c0-1.4.7-2.6 1.8-3.3A3.9 3.9 0 0 1 12 5.5Z"
          stroke="white"
          strokeWidth="1.5"
        />
        <circle cx="12" cy="12" r="2.2" fill="white" />
      </svg>
    );
  }

  if (provider === "gemini") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-label="Google Gemini Logo"
      >
        <defs>
          <linearGradient id="gemini-grad" x1="0" y1="0" x2="24" y2="24">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="50%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
        </defs>
        <circle cx="12" cy="12" r="11" fill="url(#gemini-grad)" />
        <path
          d="M12 4.5C12.5 8.8 15.2 11.5 19.5 12C15.2 12.5 12.5 15.2 12 19.5C11.5 15.2 8.8 12.5 4.5 12C8.8 11.5 11.5 8.8 12 4.5Z"
          fill="white"
        />
      </svg>
    );
  }

  if (provider === "anthropic") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-label="Anthropic Claude Logo"
      >
        <circle cx="12" cy="12" r="11" fill="#D97757" />
        <path
          d="M12 5v14M5 12h14M7.2 7.2l9.6 9.6M16.8 7.2l-9.6 9.6"
          stroke="white"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="2.1" fill="#D97757" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-label="Mock AI Logo"
    >
      <circle
        cx="12"
        cy="12"
        r="10.5"
        className="fill-muted stroke-muted-foreground"
        strokeWidth="1.5"
        strokeDasharray="3 2"
      />
      <text
        x="12"
        y="15.5"
        textAnchor="middle"
        fontSize="9"
        fontWeight="700"
        className="fill-muted-foreground"
      >
        AI
      </text>
    </svg>
  );
}

// ============================================================
// 18 UNIQUE GLOSSY 3D ROBOT MASCOTS + 6 XIANXIA HH3D PORTRAITS
// ============================================================

export interface RobotPreset {
  id: string;
  label: string;
  shellTop: string;
  shellBottom: string;
  accent: string;
  glow: string;
  visorFrom: string;
  visorTo: string;
  expression: "happy" | "bright" | "wink" | "star" | "focused" | "smile";
  accessory:
    | "crown"
    | "radar"
    | "bolt"
    | "bulb"
    | "quill"
    | "halo"
    | "twin"
    | "play"
    | "chat"
    | "headphones"
    | "code"
    | "target"
    | "bowtie"
    | "headset"
    | "lens"
    | "shield"
    | "bars"
    | "rocket";
}

export const ROBOT_PRESETS: Record<string, RobotPreset> = {
  "marketing-director": {
    id: "robot:marketing-director",
    label: "Robot Vương Miện (Chiến lược)",
    shellTop: "#FFFFFF",
    shellBottom: "#D8E0F5",
    accent: "#F59E0B",
    glow: "#38BDF8",
    visorFrom: "#0B162C",
    visorTo: "#1E293B",
    expression: "happy",
    accessory: "crown",
  },
  "market-researcher": {
    id: "robot:market-researcher",
    label: "Robot Radar (Nghiên cứu)",
    shellTop: "#F8FDFF",
    shellBottom: "#CBE7F7",
    accent: "#0284C7",
    glow: "#5EEAD4",
    visorFrom: "#081C2E",
    visorTo: "#12324D",
    expression: "bright",
    accessory: "radar",
  },
  "trend-hunter": {
    id: "robot:trend-hunter",
    label: "Robot Tia Sét (Săn Trend)",
    shellTop: "#F4FEFF",
    shellBottom: "#BFEAF5",
    accent: "#06B6D4",
    glow: "#22D3EE",
    visorFrom: "#0A192F",
    visorTo: "#172E4F",
    expression: "star",
    accessory: "bolt",
  },
  "idea-generator": {
    id: "robot:idea-generator",
    label: "Robot Bóng Đèn (Ý tưởng)",
    shellTop: "#FFFDF5",
    shellBottom: "#FBE5B6",
    accent: "#F59E0B",
    glow: "#FDE047",
    visorFrom: "#1A1625",
    visorTo: "#2D233B",
    expression: "star",
    accessory: "bulb",
  },
  "content-writer": {
    id: "robot:content-writer",
    label: "Robot Lông Vũ (Viết bài)",
    shellTop: "#FFF8FB",
    shellBottom: "#F7D3E3",
    accent: "#EC4899",
    glow: "#F9A8D4",
    visorFrom: "#1E1226",
    visorTo: "#341C42",
    expression: "happy",
    accessory: "quill",
  },
  "seo-specialist": {
    id: "robot:seo-specialist",
    label: "Robot Vòng Sáng (SEO)",
    shellTop: "#F4FFF9",
    shellBottom: "#C3F0DA",
    accent: "#059669",
    glow: "#34D399",
    visorFrom: "#071E1A",
    visorTo: "#0F3830",
    expression: "focused",
    accessory: "halo",
  },
  copywriter: {
    id: "robot:copywriter",
    label: "Robot Tinh Nghịch (Copywriter)",
    shellTop: "#FFF7F7",
    shellBottom: "#FACED2",
    accent: "#F43F5E",
    glow: "#FDA4AF",
    visorFrom: "#1F121D",
    visorTo: "#381B31",
    expression: "wink",
    accessory: "twin",
  },
  "video-creator": {
    id: "robot:video-creator",
    label: "Robot Phim Ảnh (Video)",
    shellTop: "#FAF5FF",
    shellBottom: "#E2CCF7",
    accent: "#9333EA",
    glow: "#E879F9",
    visorFrom: "#160F29",
    visorTo: "#2B194D",
    expression: "bright",
    accessory: "play",
  },
  "facebook-manager": {
    id: "robot:facebook-manager",
    label: "Robot Kết Nối (Facebook)",
    shellTop: "#F5F9FF",
    shellBottom: "#C7DCFA",
    accent: "#2563EB",
    glow: "#60A5FA",
    visorFrom: "#0B1633",
    visorTo: "#172A57",
    expression: "happy",
    accessory: "chat",
  },
  "tiktok-manager": {
    id: "robot:tiktok-manager",
    label: "Robot Tai Nghe Neon (TikTok)",
    shellTop: "#F8F7FC",
    shellBottom: "#D6D1E6",
    accent: "#DB2777",
    glow: "#2DD4BF",
    visorFrom: "#0B0D17",
    visorTo: "#1F1630",
    expression: "wink",
    accessory: "headphones",
  },
  "website-manager": {
    id: "robot:website-manager",
    label: "Robot Lập Trình (Website)",
    shellTop: "#F3FAFF",
    shellBottom: "#C2E2F7",
    accent: "#0EA5E9",
    glow: "#38BDF8",
    visorFrom: "#081826",
    visorTo: "#102E47",
    expression: "focused",
    accessory: "code",
  },
  "lead-generation": {
    id: "robot:lead-generation",
    label: "Robot Mục Tiêu (Thu Lead)",
    shellTop: "#F3FFF6",
    shellBottom: "#C2F0CE",
    accent: "#16A34A",
    glow: "#4ADE80",
    visorFrom: "#081F12",
    visorTo: "#123822",
    expression: "bright",
    accessory: "target",
  },
  "sales-assistant": {
    id: "robot:sales-assistant",
    label: "Robot Nơ Lịch Lãm (Sales)",
    shellTop: "#F5FFFC",
    shellBottom: "#C4F0E5",
    accent: "#10B981",
    glow: "#5EEAD4",
    visorFrom: "#081C1B",
    visorTo: "#113634",
    expression: "smile",
    accessory: "bowtie",
  },
  "customer-care": {
    id: "robot:customer-care",
    label: "Robot Tổng Đài (CSKH)",
    shellTop: "#F2FEFF",
    shellBottom: "#BCEBF0",
    accent: "#14B8A6",
    glow: "#67E8F9",
    visorFrom: "#081D24",
    visorTo: "#103540",
    expression: "happy",
    accessory: "headset",
  },
  "content-critic": {
    id: "robot:content-critic",
    label: "Robot Kính Lúp (Phản biện)",
    shellTop: "#FFFBF2",
    shellBottom: "#F5DEB3",
    accent: "#D97706",
    glow: "#FBBF24",
    visorFrom: "#1C160C",
    visorTo: "#332814",
    expression: "focused",
    accessory: "lens",
  },
  "quality-assurance": {
    id: "robot:quality-assurance",
    label: "Robot Khiên Bảo Vệ (QA)",
    shellTop: "#F8FAFC",
    shellBottom: "#CBD5E1",
    accent: "#0F766E",
    glow: "#34D399",
    visorFrom: "#0F172A",
    visorTo: "#1E293B",
    expression: "smile",
    accessory: "shield",
  },
  "data-analyst": {
    id: "robot:data-analyst",
    label: "Robot Biểu Đồ (Phân tích)",
    shellTop: "#F7F5FF",
    shellBottom: "#D9CEF7",
    accent: "#7C3AED",
    glow: "#A78BFA",
    visorFrom: "#130F29",
    visorTo: "#241B4B",
    expression: "bright",
    accessory: "bars",
  },
  "growth-optimizer": {
    id: "robot:growth-optimizer",
    label: "Robot Tên Lửa (Tăng trưởng)",
    shellTop: "#FDF4FF",
    shellBottom: "#F0C9FA",
    accent: "#A855F7",
    glow: "#F472B6",
    visorFrom: "#1B0D29",
    visorTo: "#33174D",
    expression: "star",
    accessory: "rocket",
  },
};

export const XIANXIA_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  src: string;
}> = [
  {
    id: "xianxia:strategy",
    label: "Tiên Hiệp — Tông Chủ Tiên Đế",
    src: "/images/agents/xianxia-strategy.jpg",
  },
  {
    id: "xianxia:intelligence",
    label: "Tiên Hiệp — Thiên Cơ Tiên Tử",
    src: "/images/agents/xianxia-intelligence.jpg",
  },
  {
    id: "xianxia:creative",
    label: "Tiên Hiệp — Hỏa Phượng Tiên Sư",
    src: "/images/agents/xianxia-creative.jpg",
  },
  {
    id: "xianxia:content",
    label: "Tiên Hiệp — Mặc Ngọc Tiên Tử",
    src: "/images/agents/xianxia-content.jpg",
  },
  {
    id: "xianxia:analytics",
    label: "Tiên Hiệp — Trận Pháp Quân Sư",
    src: "/images/agents/xianxia-analytics.jpg",
  },
  {
    id: "xianxia:crm",
    label: "Tiên Hiệp — Ngọc Hồ Tiên Nữ",
    src: "/images/agents/xianxia-crm.jpg",
  },
  {
    id: "xianxia:beauty",
    label: "Tiên Hiệp — Bạch Dao Tiên Tử (Mỹ Nữ 3D)",
    src: "/images/agents/xianxia-beauty.jpg",
  },
];

export const ALL_AVATAR_OPTIONS: ReadonlyArray<{
  id: string;
  label: string;
  group: "robot" | "xianxia";
}> = [
  ...Object.values(ROBOT_PRESETS).map((p) => ({
    id: p.id,
    label: p.label,
    group: "robot" as const,
  })),
  ...XIANXIA_PRESETS.map((x) => ({
    id: x.id,
    label: x.label,
    group: "xianxia" as const,
  })),
];

function hashSlug(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) {
    h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return h;
}

function resolveRobotPreset(slug: string, customAvatarId?: string): RobotPreset {
  if (customAvatarId?.startsWith("robot:")) {
    const key = customAvatarId.slice(6);
    if (ROBOT_PRESETS[key]) return ROBOT_PRESETS[key]!;
  }
  if (ROBOT_PRESETS[slug]) return ROBOT_PRESETS[slug]!;
  const values = Object.values(ROBOT_PRESETS);
  return values[hashSlug(slug) % values.length]!;
}

function GlossyRobotSvg({
  preset,
  uid,
  name,
  size,
}: {
  preset: RobotPreset;
  uid: string;
  name: string;
  size: number;
}) {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      role="img"
      aria-label={`Robot 3D — ${name}`}
      className="shrink-0 transition-transform duration-300 group-hover:-translate-y-1"
    >
      <defs>
        <linearGradient id={`shell-${safeUid}`} x1="25" y1="15" x2="95" y2="105" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={preset.shellTop} />
          <stop offset="100%" stopColor={preset.shellBottom} />
        </linearGradient>
        <linearGradient id={`visor-${safeUid}`} x1="30" y1="24" x2="90" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={preset.visorFrom} />
          <stop offset="100%" stopColor={preset.visorTo} />
        </linearGradient>
        <filter id={`glow-${safeUid}`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Soft Floating Shadow */}
      <ellipse cx="60" cy="113" rx="22" ry="3.6" fill="#64748B" fillOpacity="0.24" />

      {/* Top Accessories */}
      {preset.accessory === "crown" && (
        <path d="M48 16L51 7L57 12L60 5L63 12L69 7L72 16H48Z" fill={preset.accent} />
      )}
      {preset.accessory === "radar" && (
        <g>
          <path d="M60 17V9" stroke={preset.accent} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M52 10C54 5 66 5 68 10" stroke={preset.accent} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="60" cy="9" r="3" fill={preset.glow} />
        </g>
      )}
      {preset.accessory === "bolt" && (
        <path d="M62 4L54 13H60L58 20L67 10H61L62 4Z" fill={preset.accent} />
      )}
      {preset.accessory === "bulb" && (
        <g>
          <path d="M60 18V12" stroke="#94A3B8" strokeWidth="2.4" />
          <circle cx="60" cy="9" r="5" fill={preset.glow} stroke={preset.accent} strokeWidth="1.5" />
        </g>
      )}
      {preset.accessory === "quill" && (
        <path d="M60 17C64 9 74 5 80 7C75 13 67 17 60 17Z" fill={preset.accent} />
      )}
      {preset.accessory === "halo" && (
        <ellipse cx="60" cy="9" rx="16" ry="3.5" stroke={preset.accent} strokeWidth="2.4" />
      )}
      {preset.accessory === "twin" && (
        <g>
          <path d="M48 17L42 9M72 17L78 9" stroke={preset.accent} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="42" cy="8" r="2.8" fill={preset.glow} />
          <circle cx="78" cy="8" r="2.8" fill={preset.glow} />
        </g>
      )}
      {preset.accessory === "play" && (
        <g>
          <rect x="49" y="6" width="22" height="11" rx="4" fill={preset.accent} />
          <path d="M58 9L64 11.5L58 14V9Z" fill="white" />
        </g>
      )}
      {preset.accessory === "chat" && (
        <path d="M50 7H70C72 7 73 8 73 10V15C73 17 72 18 70 18H63L59 21V18H50C48 18 47 17 47 15V10C47 8 48 7 50 7Z" fill={preset.accent} />
      )}
      {preset.accessory === "headphones" && (
        <path d="M26 42C26 20 40 11 60 11C80 11 94 20 94 42" stroke={preset.accent} strokeWidth="4.5" strokeLinecap="round" />
      )}
      {preset.accessory === "code" && (
        <path d="M50 11L46 14L50 17M70 11L74 14L70 17M62 9L58 18" stroke={preset.accent} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {preset.accessory === "target" && (
        <g>
          <circle cx="60" cy="10" r="6" stroke={preset.accent} strokeWidth="2.2" />
          <circle cx="60" cy="10" r="2.5" fill={preset.glow} />
        </g>
      )}
      {preset.accessory === "headset" && (
        <g>
          <path d="M27 42C27 21 41 12 60 12C79 12 93 21 93 42" stroke={preset.accent} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M92 48C90 56 80 59 72 58" stroke={preset.accent} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      {preset.accessory === "lens" && (
        <g>
          <circle cx="77" cy="14" r="6" stroke={preset.accent} strokeWidth="2.4" fill="white" fillOpacity="0.4" />
          <path d="M72 19L68 23" stroke={preset.accent} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      {preset.accessory === "shield" && (
        <path d="M60 5L69 9V14C69 18 65 21 60 22C55 21 51 18 51 14V9L60 5Z" fill={preset.accent} />
      )}
      {preset.accessory === "bars" && (
        <g fill={preset.accent}>
          <rect x="51" y="12" width="4" height="6" rx="1.5" />
          <rect x="58" y="8" width="4" height="10" rx="1.5" />
          <rect x="65" y="5" width="4" height="13" rx="1.5" />
        </g>
      )}
      {preset.accessory === "rocket" && (
        <path d="M60 4C64 9 65 13 65 17H55C55 13 56 9 60 4Z" fill={preset.accent} />
      )}

      {/* Top Head Cap (like reference image) */}
      <rect x="47" y="15" width="26" height="8" rx="4" fill={`url(#shell-${safeUid})`} />

      {/* Left & Right Arms (floating sleek pods like reference) */}
      <path
        d="M37 72C27 76 20 88 22 97C23.5 102 30 101 33 95C36 89 39 81 40 75Z"
        fill={`url(#shell-${safeUid})`}
      />
      <path
        d="M83 72C93 76 100 88 98 97C96.5 102 90 101 87 95C84 89 81 81 80 75Z"
        fill={`url(#shell-${safeUid})`}
      />

      {/* Neck */}
      <rect x="52" y="61" width="16" height="9" rx="4" fill="#94A3B8" fillOpacity="0.45" />

      {/* Body (Egg-shaped glossy shell like reference) */}
      <path
        d="M36 74C36 65 46 64 60 64C74 64 84 65 84 74C84 92 75 105 60 105C45 105 36 92 36 74Z"
        fill={`url(#shell-${safeUid})`}
      />
      {/* Body seam line & accent */}
      <path
        d="M38 87H49V91H71V87H82"
        stroke={preset.accent}
        strokeOpacity="0.45"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Body glossy specular highlight */}
      <path
        d="M42 74C42 70 46 68 50 68C46 72 45 78 46 84C43 82 42 78 42 74Z"
        fill="white"
        fillOpacity="0.85"
      />
      {preset.accessory === "bowtie" && (
        <path d="M52 67L60 71L68 67V75L60 71L52 75V67Z" fill={preset.accent} />
      )}

      {/* Left & Right Ear Pods */}
      <rect x="20" y="34" width="10" height="17" rx="5" fill={`url(#shell-${safeUid})`} />
      <rect x="90" y="34" width="10" height="17" rx="5" fill={`url(#shell-${safeUid})`} />
      <rect x="22" y="38" width="3" height="9" rx="1.5" fill={preset.accent} fillOpacity="0.7" />
      <rect x="95" y="38" width="3" height="9" rx="1.5" fill={preset.accent} fillOpacity="0.7" />

      {/* Head Shell */}
      <rect
        x="26"
        y="18"
        width="68"
        height="46"
        rx="18"
        fill={`url(#shell-${safeUid})`}
        stroke="#CBD5E1"
        strokeOpacity="0.55"
        strokeWidth="1"
      />
      {/* Head top-left glossy reflection */}
      <path
        d="M34 23C38 20.5 46 20 53 20C44 22 37 25 33 30C31 27 32 24.5 34 23Z"
        fill="white"
        fillOpacity="0.9"
      />

      {/* Dark Glass Visor */}
      <rect
        x="32"
        y="24"
        width="56"
        height="34"
        rx="12"
        fill={`url(#visor-${safeUid})`}
      />

      {/* Glowing Eyes & Mouth (per expression) */}
      <g filter={`url(#glow-${safeUid})`}>
        {preset.expression === "happy" && (
          <>
            <path d="M43 41C43 36.5 51 36.5 51 41C49 40 45 40 43 41Z" fill={preset.glow} />
            <path d="M69 41C69 36.5 77 36.5 77 41C75 40 71 40 69 41Z" fill={preset.glow} />
            <path d="M56 46H64C64 50 56 50 56 46Z" fill={preset.glow} />
          </>
        )}
        {preset.expression === "bright" && (
          <>
            <circle cx="47" cy="39.5" r="4" fill={preset.glow} />
            <circle cx="73" cy="39.5" r="4" fill={preset.glow} />
            <circle cx="48.2" cy="38.2" r="1.2" fill="white" />
            <circle cx="74.2" cy="38.2" r="1.2" fill="white" />
            <path d="M56 47C58 49.5 62 49.5 64 47" stroke={preset.glow} strokeWidth="2.4" strokeLinecap="round" />
          </>
        )}
        {preset.expression === "wink" && (
          <>
            <circle cx="47" cy="39.5" r="3.8" fill={preset.glow} />
            <path d="M69 40C71 37.5 75 37.5 77 40" stroke={preset.glow} strokeWidth="2.8" strokeLinecap="round" />
            <path d="M56 46.5H64C64 50 56 50 56 46.5Z" fill={preset.glow} />
          </>
        )}
        {preset.expression === "star" && (
          <>
            <path d="M47 35L48.4 38.4L52 39.5L48.4 40.6L47 44L45.6 40.6L42 39.5L45.6 38.4L47 35Z" fill={preset.glow} />
            <path d="M73 35L74.4 38.4L78 39.5L74.4 40.6L73 44L71.6 40.6L68 39.5L71.6 38.4L73 35Z" fill={preset.glow} />
            <path d="M56 46.5H64C64 50 56 50 56 46.5Z" fill={preset.glow} />
          </>
        )}
        {preset.expression === "focused" && (
          <>
            <rect x="42" y="37" width="10" height="4.5" rx="2.2" fill={preset.glow} />
            <rect x="68" y="37" width="10" height="4.5" rx="2.2" fill={preset.glow} />
            <path d="M56 47H64" stroke={preset.glow} strokeWidth="2.4" strokeLinecap="round" />
          </>
        )}
        {preset.expression === "smile" && (
          <>
            <ellipse cx="47" cy="39" rx="3.4" ry="4.2" fill={preset.glow} />
            <ellipse cx="73" cy="39" rx="3.4" ry="4.2" fill={preset.glow} />
            <path d="M55 46.5C57.5 50 62.5 50 65 46.5" stroke={preset.glow} strokeWidth="2.4" strokeLinecap="round" />
          </>
        )}
      </g>
    </svg>
  );
}

export function AgentCharacterAvatar({
  slug,
  name,
  size = 88,
  customAvatarId,
}: {
  slug: string;
  name: string;
  size?: number;
  customAvatarId?: string;
}) {
  const effectiveAvatarId =
    customAvatarId ?? (slug === "xianxia-fairy" ? "xianxia:beauty" : undefined);

  if (effectiveAvatarId?.startsWith("xianxia:")) {
    const found =
      XIANXIA_PRESETS.find((x) => x.id === effectiveAvatarId) ??
      XIANXIA_PRESETS[0]!;
    return (
      <div
        style={{ width: size, height: size }}
        className="relative shrink-0 overflow-hidden rounded-2xl ring-2 ring-amber-400/70 shadow-md"
      >
        <Image
          src={found.src}
          alt={`Nhân vật Tiên Hiệp — ${name}`}
          width={size}
          height={size}
          className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
        />
      </div>
    );
  }

  const preset = resolveRobotPreset(slug, customAvatarId);
  return (
    <GlossyRobotSvg
      preset={preset}
      uid={`${slug}-${customAvatarId ?? "def"}-${size}`}
      name={name}
      size={size}
    />
  );
}
