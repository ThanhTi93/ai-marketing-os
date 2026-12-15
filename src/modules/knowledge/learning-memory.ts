import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/database";
import {
  agentEvaluations,
  agentExecutions,
  contentItems,
  contentVersions,
  growthExperiments,
} from "@/database/schema";
import { logger } from "@/lib/logger";
import {
  getCachedLearningMemory,
  setCachedLearningMemory,
} from "./cache";

export interface ApprovedStyleSample {
  title: string;
  channel: string;
  hook: string;
  bodyExcerpt: string;
  cta: string;
}

export interface LearningMemoryInput {
  feedbackItems: Array<{ score: number; verdict: string; feedback: string }>;
  winningExperiments: Array<{
    title: string;
    hypothesis: string;
    outcome: string;
    channel?: string;
  }>;
  /** Human-approved / published content samples used for Few-Shot Brand Voice learning. */
  approvedStyleSamples?: ApprovedStyleSample[];
  /** Optional legacy field — NOT populated from AI self-reviews to prevent Model Collapse. */
  topContentStrengths?: string[];
}

export interface BuildLearningMemoryParams {
  workspaceId: string;
  agentId: string;
  department: string;
}

const DEPARTMENT_CHANNEL_ALLOWLIST: Record<string, readonly string[]> = {
  Channels: ["facebook", "tiktok", "website_seo", "zalo", "email", "multi_channel"],
  Content: ["facebook", "tiktok", "website_seo", "multi_channel"],
  Production: ["facebook", "tiktok", "website_seo", "multi_channel"],
  SEO: ["website_seo", "multi_channel"],
  Ideation: ["facebook", "tiktok", "website_seo", "multi_channel"],
  Strategy: ["facebook", "tiktok", "website_seo", "zalo", "email", "multi_channel"],
  Intelligence: ["website_seo", "facebook", "tiktok", "multi_channel"],
  Analytics: ["facebook", "tiktok", "website_seo", "zalo", "email", "multi_channel"],
  CRM: ["zalo", "email", "facebook", "multi_channel"],
  "Growth/CRM": ["zalo", "email", "facebook", "multi_channel"],
  "Sales/CRM": ["zalo", "email", "facebook", "multi_channel"],
  "Support/CRM": ["zalo", "email", "facebook", "multi_channel"],
  QA: ["multi_channel"],
  Governance: ["multi_channel"],
};

const STYLE_LEARNING_DEPARTMENTS = new Set([
  "Content",
  "Production",
  "SEO",
  "Channels",
]);

/**
 * Formats role-scoped human feedback, KPI-proven winning experiments, and
 * human-approved Few-Shot Brand Voice samples into a compact prompt block.
 */
export function formatLearningMemoryBlock(input: LearningMemoryInput): string {
  const sections: string[] = [];

  const positiveFeedback = input.feedbackItems.filter(
    (f) => f.verdict === "PASS" && f.score >= 80,
  );
  const correctiveFeedback = input.feedbackItems.filter(
    (f) => f.verdict !== "PASS" || f.score < 70,
  );

  if (positiveFeedback.length > 0) {
    sections.push(
      "Phản hồi tích cực từ người quản trị (nên tiếp tục phát huy):\n" +
        positiveFeedback
          .slice(0, 3)
          .map(
            (f) =>
              `- [${f.verdict} ${f.score}/100] ${f.feedback.slice(0, 180)}`,
          )
          .join("\n"),
    );
  }

  if (correctiveFeedback.length > 0) {
    sections.push(
      "Lỗi đã bị đánh dấu trước đây (TUYỆT ĐỐI tránh lặp lại):\n" +
        correctiveFeedback
          .slice(0, 3)
          .map(
            (f) =>
              `- [${f.verdict} ${f.score}/100] ${f.feedback.slice(0, 180)}`,
          )
          .join("\n"),
    );
  }

  if (input.winningExperiments.length > 0) {
    sections.push(
      "Thử nghiệm tăng trưởng đã thắng thực tế (nên nhân rộng):\n" +
        input.winningExperiments
          .slice(0, 4)
          .map(
            (e) =>
              `- ${e.title}: ${e.outcome || e.hypothesis}`.slice(0, 200),
          )
          .join("\n"),
    );
  }

  if (input.approvedStyleSamples && input.approvedStyleSamples.length > 0) {
    sections.push(
      "Mẫu văn phong chuẩn đã được con người duyệt (Few-Shot Style — học nhịp điệu & cách viết này):\n" +
        input.approvedStyleSamples
          .slice(0, 2)
          .map(
            (s, idx) =>
              `Mẫu #${idx + 1} [${s.channel}] "${s.title.slice(0, 90)}"\n` +
              (s.hook ? `  Hook: ${s.hook.slice(0, 140)}\n` : "") +
              `  Trích đoạn: ${s.bodyExcerpt.slice(0, 220)}` +
              (s.cta ? `\n  CTA: ${s.cta.slice(0, 100)}` : ""),
          )
          .join("\n"),
    );
  }

  if (input.topContentStrengths && input.topContentStrengths.length > 0) {
    sections.push(
      "Điểm mạnh đã giúp nội dung đạt Quality Gate (>=85đ):\n" +
        input.topContentStrengths
          .slice(0, 4)
          .map((s) => `- ${s.slice(0, 160)}`)
          .join("\n"),
    );
  }

  if (sections.length === 0) return "";
  return `=== BỘ NHỚ KINH NGHIỆM RIÊNG CỦA AGENT (ROLE-SCOPED) ===\n${sections.join("\n\n")}`.slice(
    0,
    2400,
  );
}

/**
 * Loads strictly role-isolated human feedback, department-relevant winning experiments,
 * and (for Content/Channels) top human-approved Few-Shot style samples.
 */
export async function buildWorkspaceLearningMemory(
  params: BuildLearningMemoryParams,
): Promise<string> {
  const { workspaceId, agentId, department } = params;
  const cached = getCachedLearningMemory(workspaceId, agentId, department);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const db = getDb();
    const shouldLoadStyleSamples = STYLE_LEARNING_DEPARTMENTS.has(department);

    const [evalRows, expRows, approvedRows] = await Promise.all([
      db
        .select({
          score: agentEvaluations.score,
          verdict: agentEvaluations.verdict,
          feedback: agentEvaluations.feedback,
        })
        .from(agentEvaluations)
        .innerJoin(
          agentExecutions,
          eq(agentEvaluations.executionId, agentExecutions.id),
        )
        .where(
          and(
            eq(agentEvaluations.workspaceId, workspaceId),
            eq(agentExecutions.agentId, agentId),
          ),
        )
        .orderBy(desc(agentEvaluations.createdAt))
        .limit(8),
      db
        .select({
          title: growthExperiments.title,
          hypothesis: growthExperiments.hypothesis,
          outcomeSummary: growthExperiments.outcomeSummary,
          channel: growthExperiments.channel,
        })
        .from(growthExperiments)
        .where(
          and(
            eq(growthExperiments.workspaceId, workspaceId),
            eq(growthExperiments.status, "won"),
          ),
        )
        .orderBy(desc(growthExperiments.updatedAt))
        .limit(8),
      shouldLoadStyleSamples
        ? db
            .select({
              title: contentVersions.title,
              channel: contentItems.channel,
              hook: contentVersions.hook,
              body: contentVersions.body,
              cta: contentVersions.cta,
            })
            .from(contentItems)
            .innerJoin(
              contentVersions,
              and(
                eq(contentVersions.contentItemId, contentItems.id),
                eq(contentVersions.version, contentItems.currentVersion),
              ),
            )
            .where(
              and(
                eq(contentItems.workspaceId, workspaceId),
                inArray(contentItems.status, ["approved", "published"]),
              ),
            )
            .orderBy(desc(contentItems.updatedAt))
            .limit(2)
        : Promise.resolve([]),
    ]);

    const feedbackItems = evalRows
      .filter((r) => r.feedback && r.feedback.trim().length > 0)
      .map((r) => ({
        score: r.score,
        verdict: r.verdict,
        feedback: r.feedback.trim(),
      }));

    const allowedChannels = DEPARTMENT_CHANNEL_ALLOWLIST[department] ?? [
      "multi_channel",
    ];
    const winningExperiments = expRows
      .filter(
        (e) =>
          !e.channel ||
          allowedChannels.includes(e.channel) ||
          e.channel === "multi_channel",
      )
      .slice(0, 4)
      .map((e) => ({
        title: e.title,
        hypothesis: e.hypothesis,
        outcome: e.outcomeSummary?.trim() ?? "",
        channel: e.channel,
      }));

    const approvedStyleSamples: ApprovedStyleSample[] = approvedRows.map(
      (r) => ({
        title: r.title,
        channel: r.channel,
        hook: r.hook,
        bodyExcerpt: r.body.replace(/\s+/g, " ").trim().slice(0, 220),
        cta: r.cta,
      }),
    );

    const formatted = formatLearningMemoryBlock({
      feedbackItems,
      winningExperiments,
      approvedStyleSamples,
    });
    setCachedLearningMemory(workspaceId, agentId, department, formatted);
    return formatted;
  } catch (err) {
    logger.warn("Failed to build role-scoped learning memory", {
      workspaceId,
      agentId,
      department,
      err,
    });
    return "";
  }
}
