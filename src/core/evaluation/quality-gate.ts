import "server-only";
import type {
  ContentSeoMeta,
  QualityCriteriaScores,
  ReviewIssueItem,
} from "@/database/schema/marketing";
import { normalizeVietnameseText } from "@/modules/knowledge/chunker";

export const DEFAULT_PASS_THRESHOLD = 85;

export const QUALITY_RUBRIC_WEIGHTS: QualityCriteriaScores = {
  targetAudienceFit: 20,
  practicalValue: 20,
  engagementHook: 15,
  seoPlatformOpt: 15,
  conversionPotential: 15,
  factualAccuracy: 10,
  brandConsistency: 5,
};

export interface QualityGateInput {
  channel: string;
  title: string;
  hook: string;
  body: string;
  cta: string;
  hashtags: readonly string[];
  seoMeta?: ContentSeoMeta;
  forbiddenVocabulary?: readonly string[];
  passThreshold?: number;
  aiCritique?: {
    totalScore: number;
    verdict: "PASS" | "REVISE" | "BLOCKED";
    hasCriticalViolation: boolean;
    strengths: readonly string[];
    issues: ReadonlyArray<{
      severity: "critical" | "high" | "medium" | "low";
      description: string;
      suggestion: string;
    }>;
  } | null;
}

export interface QualityGateEvaluation {
  totalScore: number;
  criteriaScores: QualityCriteriaScores;
  strengths: string[];
  issues: ReviewIssueItem[];
  hasCriticalViolation: boolean;
  finalDecision: "PASS" | "REVISE" | "BLOCKED";
}

// Patterns matched against accent-stripped, lowercased, whitespace-collapsed text
// so unaccented Vietnamese, NFD Unicode, or extra spaces cannot bypass hard-blocks.
const NORMALIZED_POLICY_VIOLATION_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  label: string;
  suggestion: string;
}> = [
  {
    pattern:
      /\b(?:cam ket\s+100\s*%|chac chan\s+100\s*%|dam bao(?:\s+len)?\s+top\s*1\s*google\b)/i,
    label:
      "Tuyên bố cam kết tuyệt đối (100% / Top 1 Google) vi phạm chính sách nền tảng.",
    suggestion:
      "Thay bằng cam kết có điều kiện, minh bạch dựa trên dữ liệu thực tế hoặc quy trình triển khai.",
  },
  {
    pattern: /\b(?:chua khoi hoan toan\b|tri dut diem\s+100\s*%)/i,
    label:
      "Tuyên bố y tế/hiệu quả phóng đại bị cấm trên Facebook/TikTok/Google Ads.",
    suggestion:
      "Sử dụng ngôn ngữ mô tả hỗ trợ trung thực và có căn cứ kiểm chứng.",
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function normalizeForPolicyCheck(text: string): string {
  return normalizeVietnameseText(text).replace(/\s+/g, " ").trim();
}

/**
 * Deterministic + AI-assisted 100-Point Content Evaluation Engine (Section 13).
 * Hard-block rules are ALWAYS enforced in code so an AI agent can never falsely mark PASS.
 */
export function evaluateContentQualityGate(
  input: QualityGateInput,
): QualityGateEvaluation {
  const passThreshold = input.passThreshold ?? DEFAULT_PASS_THRESHOLD;
  const issues: ReviewIssueItem[] = [];
  const strengths: string[] = [];

  const seoParts = [
    input.seoMeta?.primaryKeyword ?? "",
    input.seoMeta?.metaTitle ?? "",
    input.seoMeta?.metaDescription ?? "",
    input.seoMeta?.slug ?? "",
  ].filter(Boolean);

  const fullText = [
    input.title,
    input.hook,
    input.body,
    input.cta,
    input.hashtags.join(" "),
    ...seoParts,
  ].join("\n");
  const normFull = normalizeForPolicyCheck(fullText);

  let targetAudienceFit = 18;
  let practicalValue = 18;
  let engagementHook = 14;
  let seoPlatformOpt = 14;
  let conversionPotential = 14;
  let factualAccuracy = 10;
  let brandConsistency = 5;
  let hasCriticalViolation = false;
  let aiRequestedRevise = false;

  // 1. Structural & Engagement Hook check
  const trimmedHook = input.hook.trim();
  if (trimmedHook.length < 15) {
    engagementHook -= 7;
    issues.push({
      severity: "high",
      category: "engagement_hook",
      description:
        "Hook mở đầu quá ngắn hoặc bị trống, khó giữ chân người đọc.",
      evidence: `hook.length = ${trimmedHook.length}`,
      suggestion:
        "Viết câu Hook mở đầu đánh thẳng vào nỗi đau hoặc lợi ích cụ thể (tối thiểu 20 ký tự).",
    });
  } else {
    strengths.push("Có Hook mở đầu rõ ràng, trực diện.");
  }

  // 2. Practical Value & Substance check
  const wordCount = input.body.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount < 25) {
    practicalValue -= 10;
    targetAudienceFit -= 5;
    issues.push({
      severity: "high",
      category: "practical_value",
      description:
        "Nội dung chính quá ngắn, thiếu giá trị thực tế cho khách hàng mục tiêu.",
      evidence: `body.wordCount = ${wordCount}`,
      suggestion:
        "Bổ sung ví dụ thực tế, phân tích nỗi đau hoặc các bước hành động cụ thể.",
    });
  } else {
    strengths.push(`Nội dung có chiều sâu hợp lý (${wordCount} từ).`);
  }

  // 3. Conversion Potential (CTA) check
  const trimmedCta = input.cta.trim();
  if (trimmedCta.length < 10) {
    conversionPotential -= 9;
    issues.push({
      severity: "high",
      category: "conversion_potential",
      description:
        "Thiếu CTA rõ ràng để chuyển đổi người đọc thành khách hàng tiềm năng.",
      evidence: `cta.length = ${trimmedCta.length}`,
      suggestion:
        "Bổ sung CTA cụ thể (đăng ký tư vấn, nhắn tin nhận checklist, đặt lịch demo...).",
    });
  } else {
    strengths.push("Có lời kêu gọi hành động (CTA) hướng tới chuyển đổi.");
  }

  // 4. Platform / SEO Optimization check
  if (input.channel === "website") {
    const metaTitleLen = input.seoMeta?.metaTitle?.trim().length ?? 0;
    const metaDescLen = input.seoMeta?.metaDescription?.trim().length ?? 0;
    if (metaTitleLen > 75 || metaDescLen > 175) {
      seoPlatformOpt -= 4;
      issues.push({
        severity: "medium",
        category: "seo_platform_opt",
        description:
          "Meta Title hoặc Meta Description vượt độ dài khuyến nghị SEO.",
        evidence: `metaTitle=${metaTitleLen}, metaDescription=${metaDescLen}`,
        suggestion:
          "Giữ Meta Title <= 65 ký tự và Meta Description <= 160 ký tự.",
      });
    }
  } else if (
    (input.channel === "facebook" || input.channel === "tiktok") &&
    input.hashtags.length > 10
  ) {
    seoPlatformOpt -= 5;
    issues.push({
      severity: "medium",
      category: "seo_platform_opt",
      description: "Quá nhiều hashtag có thể giảm phân phối tự nhiên.",
      evidence: `hashtags.length = ${input.hashtags.length}`,
      suggestion: "Giữ 3–5 hashtag trọng tâm liên quan trực tiếp đến chủ đề.",
    });
  }

  // 5. Hard-Block Platform Policy & Exaggeration Checks (accent/NFD/space resilient)
  for (const rule of NORMALIZED_POLICY_VIOLATION_PATTERNS) {
    const match = rule.pattern.exec(normFull);
    if (match) {
      hasCriticalViolation = true;
      factualAccuracy = Math.min(factualAccuracy, 2);
      issues.push({
        severity: "critical",
        category: "policy_compliance",
        description: rule.label,
        evidence: `Phát hiện cụm từ vi phạm: "${match[0]}"`,
        suggestion: rule.suggestion,
      });
    }
  }

  // 6. Brand Forbidden Vocabulary Check (whitespace & accent normalized)
  if (input.forbiddenVocabulary && input.forbiddenVocabulary.length > 0) {
    for (const forbidden of input.forbiddenVocabulary) {
      const cleanWord = forbidden.trim();
      if (!cleanWord) continue;
      const normForbidden = normalizeForPolicyCheck(cleanWord);
      if (normForbidden && normFull.includes(normForbidden)) {
        brandConsistency = Math.max(0, brandConsistency - 3);
        issues.push({
          severity: "high",
          category: "brand_consistency",
          description: `Sử dụng từ vựng nằm trong danh sách cấm của Brand Guidelines: "${cleanWord}".`,
          evidence: `Matched forbidden term: ${cleanWord}`,
          suggestion: `Loại bỏ hoặc thay thế cụm từ "${cleanWord}" theo đúng Brand Voice.`,
        });
      }
    }
  }

  // 7. Merge AI Critic / QA Assessment (AI cannot bypass code hard-blocks; stricter AI verdicts are respected)
  if (input.aiCritique) {
    if (
      input.aiCritique.hasCriticalViolation ||
      input.aiCritique.verdict === "BLOCKED"
    ) {
      hasCriticalViolation = true;
      factualAccuracy = Math.min(factualAccuracy, 2);
    }
    if (input.aiCritique.verdict === "REVISE") {
      aiRequestedRevise = true;
    }

    for (const s of input.aiCritique.strengths) {
      if (!strengths.includes(s)) strengths.push(s);
    }

    for (const aiIssue of input.aiCritique.issues) {
      if (aiIssue.severity === "critical") {
        hasCriticalViolation = true;
      }
      issues.push({
        severity: aiIssue.severity,
        category: "ai_critic_review",
        description: aiIssue.description,
        evidence: "Đánh giá độc lập từ AI Critic / QA",
        suggestion: aiIssue.suggestion,
      });
    }

    // Scale rubric proportionally if AI score is lower than deterministic baseline
    const deterministicSum =
      targetAudienceFit +
      practicalValue +
      engagementHook +
      seoPlatformOpt +
      conversionPotential +
      factualAccuracy +
      brandConsistency;

    if (
      input.aiCritique.totalScore < deterministicSum &&
      deterministicSum > 0
    ) {
      const ratio = input.aiCritique.totalScore / deterministicSum;
      targetAudienceFit = clamp(targetAudienceFit * ratio, 0, 20);
      practicalValue = clamp(practicalValue * ratio, 0, 20);
      engagementHook = clamp(engagementHook * ratio, 0, 15);
      seoPlatformOpt = clamp(seoPlatformOpt * ratio, 0, 15);
      conversionPotential = clamp(conversionPotential * ratio, 0, 15);
      factualAccuracy = clamp(factualAccuracy * ratio, 0, 10);
      brandConsistency = clamp(brandConsistency * ratio, 0, 5);
    }
  }

  const criteriaScores: QualityCriteriaScores = {
    targetAudienceFit: clamp(targetAudienceFit, 0, 20),
    practicalValue: clamp(practicalValue, 0, 20),
    engagementHook: clamp(engagementHook, 0, 15),
    seoPlatformOpt: clamp(seoPlatformOpt, 0, 15),
    conversionPotential: clamp(conversionPotential, 0, 15),
    factualAccuracy: clamp(factualAccuracy, 0, 10),
    brandConsistency: clamp(brandConsistency, 0, 5),
  };

  const totalScore =
    criteriaScores.targetAudienceFit +
    criteriaScores.practicalValue +
    criteriaScores.engagementHook +
    criteriaScores.seoPlatformOpt +
    criteriaScores.conversionPotential +
    criteriaScores.factualAccuracy +
    criteriaScores.brandConsistency;

  const hasHighOrCritical = issues.some(
    (i) => i.severity === "critical" || i.severity === "high",
  );

  let finalDecision: "PASS" | "REVISE" | "BLOCKED";
  if (hasCriticalViolation) {
    finalDecision = "BLOCKED";
  } else if (
    totalScore >= passThreshold &&
    !hasHighOrCritical &&
    !aiRequestedRevise
  ) {
    finalDecision = "PASS";
  } else {
    finalDecision = "REVISE";
  }

  return {
    totalScore,
    criteriaScores,
    strengths,
    issues,
    hasCriticalViolation,
    finalDecision,
  };
}
