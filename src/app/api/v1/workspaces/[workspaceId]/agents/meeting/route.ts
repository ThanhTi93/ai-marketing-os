import { z } from "zod";
import { reportAgentHandoff } from "@/core/agent-engine/live-telemetry";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { AgentService } from "@/modules/agents/service";
import { sanitizeUntrustedWebText } from "@/modules/knowledge/web-learning";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

const meetingSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(4, "Chủ đề cuộc họp cần tối thiểu 4 ký tự.")
    .max(300),
});

interface MeetingTurnResult {
  round: number;
  agentSlug: string;
  agentName: string;
  role: string;
  stance: "propose" | "evidence" | "critique" | "decide";
  summary: string;
  keyPoints: string[];
  durationMs: number;
  status: "completed" | "failed";
}

function extractSummaryAndPoints(
  output: Record<string, unknown> | null,
  fallback: string,
): { summary: string; keyPoints: string[] } {
  if (!output) return { summary: fallback, keyPoints: [] };

  const summaryCandidate =
    (typeof output.summary === "string" && output.summary) ||
    (typeof output.executiveSummary === "string" && output.executiveSummary) ||
    (typeof output.decisionSummary === "string" && output.decisionSummary) ||
    fallback;

  const keyPoints: string[] = [];
  const arrayFields = [
    "recommendedActions",
    "keyPoints",
    "insights",
    "issues",
    "strengths",
    "experiments",
  ];
  for (const field of arrayFields) {
    const val = output[field];
    if (Array.isArray(val)) {
      for (const item of val.slice(0, 3)) {
        if (typeof item === "string") {
          keyPoints.push(item.slice(0, 180));
        } else if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          const text =
            (typeof obj.title === "string" && obj.title) ||
            (typeof obj.action === "string" && obj.action) ||
            (typeof obj.description === "string" && obj.description) ||
            (typeof obj.finding === "string" && obj.finding);
          if (text) keyPoints.push(text.slice(0, 180));
        }
      }
      if (keyPoints.length >= 3) break;
    }
  }

  return {
    summary: summaryCandidate.slice(0, 420),
    keyPoints: keyPoints.slice(0, 4),
  };
}

/**
 * Runs a REAL 4-Agent War-Room Meeting & Debate:
 * 1. AI Marketing Director (Proposes strategy)
 * 2. AI Market Researcher (Brings customer/competitor evidence)
 * 3. AI Content Critic (Red-Teams & debates weaknesses!)
 * 4. AI Growth Optimizer (Synthesizes debate & locks action plan + KPIs)
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:meeting");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const rawBody = await request.json();
    const parsed = meetingSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Chủ đề cuộc họp không hợp lệ.",
      );
    }

    const topic = sanitizeUntrustedWebText(parsed.data.topic);
    const agentService = new AgentService();
    const allAgents = await agentService.listAgents(workspaceId);
    const bySlug = new Map(allAgents.map((a) => [a.slug, a]));

    const lineup = [
      {
        slug: "market-researcher",
        stance: "evidence" as const,
        handoffType: "meeting" as const,
        nextSlug: "growth-optimizer",
        nextName: "AI Growth Optimizer",
        buildPrompt: () => ({
          prompt: `Mở đầu cuộc họp chiến lược về chủ đề: "${topic}". Hãy đưa ra bằng chứng thực tế về chân dung khách hàng, nỗi đau cốt lõi, đối thủ và khoảng trống thị trường cần khai thác.`,
          topic,
        }),
      },
      {
        slug: "growth-optimizer",
        stance: "propose" as const,
        handoffType: "handoff" as const,
        nextSlug: "content-critic",
        nextName: "AI Content Critic",
        buildPrompt: (transcript: string) => ({
          prompt: `Dựa trên nghiên cứu thị trường về "${topic}", hãy đề xuất kế hoạch hành động cụ thể, thử nghiệm tăng trưởng và KPI chuyển đổi kỳ vọng.\n\nBiên bản trước đó:\n${transcript}`,
        }),
      },
      {
        slug: "content-critic",
        stance: "critique" as const,
        handoffType: "debate" as const,
        nextSlug: "marketing-director",
        nextName: "AI Marketing Director",
        buildPrompt: (transcript: string) => ({
          prompt: `Bạn đóng vai PHẢN BIỆN GAY GẮT (Red-Team) trong cuộc họp về "${topic}". Đừng khen suông! Hãy tranh luận thẳng thắn, chỉ ra ít nhất 2-3 điểm yếu, rủi ro tốn ngân sách hoặc giả định sai trong đề xuất của Researcher và Growth Optimizer, kèm cách sửa.`,
          draftContent: `Đề xuất cuộc họp về "${topic}":\n${transcript}`.slice(
            0,
            6000,
          ),
        }),
      },
      {
        slug: "marketing-director",
        stance: "decide" as const,
        handoffType: "approve" as const,
        nextSlug: "marketing-director",
        nextName: "AI Marketing Director",
        buildPrompt: (transcript: string) => ({
          prompt: `Với vai trò AI Marketing Director chủ trì và chốt quyết định cuối cùng về "${topic}", hãy dung hòa bằng chứng thị trường, đề xuất tăng trưởng và các điểm phản biện của Critic, chốt kế hoạch triển khai ưu tiên kèm phân công nhân sự và KPI đo lường cụ thể.\n\nToàn bộ tranh luận:\n${transcript.slice(-4500)}`,
        }),
      },
    ];

    const turns: MeetingTurnResult[] = [];
    let transcript = "";

    for (let i = 0; i < lineup.length; i++) {
      const step = lineup[i]!;
      const agent = bySlug.get(step.slug);
      if (!agent || agent.status !== "active") continue;

      if (i > 0) {
        await new Promise((r) => setTimeout(r, 800));
      }

      reportAgentHandoff({
        workspaceId,
        fromSlug: agent.slug,
        fromName: agent.name,
        toSlug: "conference-table",
        toName: "Phòng Họp Trung Tâm",
        type: step.stance === "critique" ? "debate" : "meeting",
        message:
          step.stance === "propose"
            ? `Bắt đầu cuộc họp về "${topic.slice(0, 60)}"`
            : step.stance === "evidence"
              ? "Đang trình bày số liệu khách hàng & đối thủ..."
              : step.stance === "critique"
                ? "🔥 Đang phản biện & chỉ ra lỗ hổng trong kế hoạch!"
                : "✅ Đang tổng hợp tranh luận & chốt phương án KPI!",
      });

      const execRes = await agentService.executeAgent({
        actor: access.actor,
        actorPermissions: access.permissions,
        workspaceId,
        agentId: agent.id,
        input: {
          input: step.buildPrompt(transcript),
        },
        correlationId,
      });

      const ok = execRes.execution.status === "completed";
      const extracted = extractSummaryAndPoints(
        execRes.execution.outputPayload,
        execRes.execution.decisionSummary ||
          execRes.execution.errorMessage ||
          "Đã phát biểu trong cuộc họp.",
      );

      turns.push({
        round: i + 1,
        agentSlug: agent.slug,
        agentName: agent.name,
        role: agent.role,
        stance: step.stance,
        summary: extracted.summary,
        keyPoints: extracted.keyPoints,
        durationMs: execRes.execution.durationMs,
        status: ok ? "completed" : "failed",
      });

      // Only append successful turns into the shared meeting transcript (never feed API errors into downstream agents!)
      if (ok) {
        transcript = `${transcript}\n[${agent.name}]: ${extracted.summary}\n${extracted.keyPoints.map((p) => `- ${p}`).join("\n")}\n`.slice(
          -6000,
        );
      }

      reportAgentHandoff({
        workspaceId,
        fromSlug: agent.slug,
        fromName: agent.name,
        toSlug: step.nextSlug,
        toName: step.nextName,
        type: step.handoffType,
        message: extracted.summary.slice(0, 140),
      });
    }

    return apiSuccess(
      {
        topic,
        turns,
        completedAt: new Date().toISOString(),
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
