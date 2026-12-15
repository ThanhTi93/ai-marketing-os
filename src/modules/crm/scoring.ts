import type { QualificationTier } from "./schemas";

export interface DeterministicLeadScoreResult {
  score: number;
  qualificationTier: QualificationTier;
  breakdown: {
    contactScore: number;
    needScore: number;
    budgetScore: number;
    timelineScore: number;
  };
  identifiedNeeds: string[];
  requiresHumanHandoff: boolean;
  handoffReason: string | null;
}

const HIGH_VALUE_HANDOFF_THRESHOLD_VND = 100_000_000;

const ESCALATION_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /(khieu\s*nai|khiếu\s*nại|phàn\s*nàn|complaint|tố\s*cáo|bóc\s*phốt)/i,
    reason: "Khách hàng có dấu hiệu khiếu nại — cần nhân sự CSKH xử lý trực tiếp.",
  },
  {
    pattern: /(hoan\s*tien|hoàn\s*tiền|refund|bồi\s*thường|đền\s*bù|hủy\s*hợp\s*đồng)/i,
    reason: "Yêu cầu hoàn tiền/hủy hợp đồng — bắt buộc chuyển giao con người phê duyệt.",
  },
  {
    pattern: /(phap\s*ly|pháp\s*lý|luật\s*sư|legal|kiện|hợp\s*đồng\s*đặc\s*biệt|nda)/i,
    reason: "Nội dung liên quan pháp lý/hợp đồng — cần bộ phận chuyên trách rà soát.",
  },
  {
    pattern: /(chiết\s*khấu\s*đặc\s*biệt|giảm\s*giá\s*sâu|gặp\s*giám\s*đốc|enterprise|độc\s*quyền)/i,
    reason: "Yêu cầu chiết khấu đặc biệt/Enterprise — cần Sales Manager đàm phán trực tiếp.",
  },
];

export function normalizeEmail(email?: string | null): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, "").trim();
  if (digits.length < 7) return null;
  // Normalize Vietnamese +84 / 84 prefix to 0xxx for consistent deduplication
  if (digits.startsWith("+84") && digits.length >= 11) {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith("84") && digits.length >= 10) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function scoreToQualificationTier(score: number): QualificationTier {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (clamped >= 75) return "HOT";
  if (clamped >= 50) return "WARM";
  if (clamped >= 25) return "COLD";
  return "UNQUALIFIED";
}

export function detectHumanHandoffTrigger(params: {
  text?: string | null;
  estimatedValueVnd?: number;
}): { requiresHumanHandoff: boolean; handoffReason: string | null } {
  if (
    typeof params.estimatedValueVnd === "number" &&
    params.estimatedValueVnd >= HIGH_VALUE_HANDOFF_THRESHOLD_VND
  ) {
    return {
      requiresHumanHandoff: true,
      handoffReason: `Giá trị cơ hội cao (${params.estimatedValueVnd.toLocaleString("vi-VN")} VND >= 100.000.000 VND) — cần Sales phụ trách trực tiếp.`,
    };
  }

  const text = params.text?.trim() ?? "";
  if (text.length > 0) {
    for (const rule of ESCALATION_PATTERNS) {
      if (rule.pattern.test(text)) {
        return {
          requiresHumanHandoff: true,
          handoffReason: rule.reason,
        };
      }
    }
  }

  return { requiresHumanHandoff: false, handoffReason: null };
}

export function computeDeterministicLeadScore(input: {
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  needSummary?: string | null;
  budgetRange?: string | null;
  estimatedValueVnd?: number;
  timeline?: string | null;
}): DeterministicLeadScoreResult {
  let contactScore = 0;
  if (normalizeEmail(input.email)) contactScore += 10;
  if (normalizePhone(input.phone)) contactScore += 15;
  if (input.company && input.company.trim().length >= 2) contactScore += 10;
  contactScore = Math.min(35, contactScore);

  let needScore = 0;
  const needText = input.needSummary?.trim() ?? "";
  const identifiedNeeds: string[] = [];
  if (needText.length >= 25) {
    needScore += 15;
    identifiedNeeds.push(needText.slice(0, 140));
  } else if (needText.length >= 8) {
    needScore += 8;
    identifiedNeeds.push(needText);
  }
  if (/(báo\s*giá|tư\s*vấn|demo|triển\s*khai|mua|đăng\s*ký|gói|dịch\s*vụ)/i.test(needText)) {
    needScore += 10;
  }
  needScore = Math.min(25, needScore);

  let budgetScore = 0;
  const estVal = input.estimatedValueVnd ?? 0;
  if (estVal >= 50_000_000) {
    budgetScore = 25;
  } else if (estVal >= 10_000_000) {
    budgetScore = 18;
  } else if (estVal > 0 || (input.budgetRange && input.budgetRange.trim().length >= 3)) {
    budgetScore = 12;
  }

  let timelineScore = 0;
  const tl = input.timeline?.trim() ?? "";
  if (/(ngay|tuần\s*này|tháng\s*này|gấp|urgent|7\s*ngày|14\s*ngày)/i.test(tl)) {
    timelineScore = 15;
  } else if (tl.length >= 3) {
    timelineScore = 8;
  }

  const score = Math.max(
    0,
    Math.min(100, contactScore + needScore + budgetScore + timelineScore),
  );
  const qualificationTier = scoreToQualificationTier(score);
  const handoff = detectHumanHandoffTrigger({
    text: `${needText} ${tl} ${input.budgetRange ?? ""}`,
    estimatedValueVnd: estVal,
  });

  return {
    score,
    qualificationTier,
    breakdown: {
      contactScore,
      needScore,
      budgetScore,
      timelineScore,
    },
    identifiedNeeds,
    requiresHumanHandoff: handoff.requiresHumanHandoff,
    handoffReason: handoff.handoffReason,
  };
}
