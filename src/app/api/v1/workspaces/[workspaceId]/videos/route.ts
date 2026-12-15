import { reportAgentHandoff } from "@/core/agent-engine/live-telemetry";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { AgentService } from "@/modules/agents/service";
import { KnowledgeService } from "@/modules/knowledge/service";
import { listWorkspaceRenderedVideos } from "@/modules/video-studio/renderer";
import { generateVideoScriptSchema } from "@/modules/video-studio/schemas";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

/**
 * GET /api/v1/workspaces/[workspaceId]/videos
 * Lists all rendered 9:16 MP4 videos for the workspace.
 */
export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");
    const videos = (await listWorkspaceRenderedVideos(workspaceId)).map((v) => ({
      ...v,
      videoUrl: `/api/v1/workspaces/${workspaceId}/videos/${v.id}/file`,
    }));
    return apiSuccess({ videos }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

/**
 * POST /api/v1/workspaces/[workspaceId]/videos
 * Runs AI Video Creator (and optionally AI Idea Generator) to produce a real 5-7 scene
 * TikTok / Facebook Reels storyboard ready for 1-click MP4 rendering.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "videos:generate-script");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const rawBody = await parseJsonBody(request);
    const parsed = generateVideoScriptSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Dữ liệu tạo kịch bản không hợp lệ.",
      );
    }

    const { topic, platform, targetDurationSec } = parsed.data;
    const agentService = new AgentService();
    const kbService = new KnowledgeService();

    const [agents, profile] = await Promise.all([
      agentService.listAgents(workspaceId),
      kbService.getBusinessProfile(workspaceId).catch(() => ({ brand: null })),
    ]);
    const brandName = profile.brand?.name?.trim() || "AI Marketing OS";

    const videoAgent =
      agents.find((a) => a.slug === "video-creator" && a.status === "active") ??
      agents.find((a) => a.slug === "tiktok-manager" && a.status === "active") ??
      agents.find((a) => a.status === "active");

    if (!videoAgent) {
      throw new ValidationError(
        "Chưa có AI Video Creator đang hoạt động trong workspace.",
      );
    }

    reportAgentHandoff({
      workspaceId,
      fromSlug: "idea-generator",
      fromName: "AI Idea Generator",
      toSlug: videoAgent.slug,
      toName: videoAgent.name,
      type: "handoff",
      message: `Lên kịch bản video 9:16 cho ${platform === "tiktok" ? "TikTok" : "Facebook Reels"}: "${topic.slice(0, 60)}"`,
    });

    const platformLabel =
      platform === "tiktok" ? "TikTok (9:16)" : "Facebook Reels (9:16)";

    const execRes = await agentService.executeAgent({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      agentId: videoAgent.id,
      input: {
        input: {
          prompt: `Hãy tạo kịch bản video ngắn ${platformLabel} dài khoảng ${targetDurationSec} giây cho thương hiệu "${brandName}" về chủ đề: "${topic}". Chia thành đúng 5 đến 6 phân cảnh ngắn gọn, giàu sức hút: Cảnh 1 là Hook 3 giây đầu cực mạnh, các cảnh giữa nêu nỗi đau & giải pháp thực tế, cảnh cuối là CTA chuyển đổi rõ ràng. Mỗi cảnh có onScreenText ngắn (tối đa 12 từ) để hiển thị phụ đề kiểu CapCut và dialogue tự nhiên để AI đọc voice tiếng Việt.`,
          durationSeconds: targetDurationSec,
          platform: platform === "tiktok" ? "tiktok" : "facebook_reels",
        },
      },
      correlationId,
    });

    if (execRes.execution.status !== "completed" || !execRes.execution.outputPayload) {
      throw new ValidationError(
        execRes.execution.errorMessage ?? "AI tạo kịch bản video thất bại.",
      );
    }

    const out = execRes.execution.outputPayload;
    const rawStoryboard = Array.isArray(out.storyboard) ? out.storyboard : [];

    const scenes =
      rawStoryboard.length >= 2
        ? rawStoryboard.slice(0, 8).map((item, idx) => {
            const s = (item ?? {}) as Record<string, unknown>;
            const dur =
              typeof s.durationSec === "number"
                ? s.durationSec
                : typeof s.durationSeconds === "number"
                  ? s.durationSeconds
                  : 5;
            return {
              sceneNumber: idx + 1,
              durationSec: dur >= 2 ? Math.min(15, Math.round(dur)) : 5,
              visualShot:
                typeof s.visualShot === "string" ? s.visualShot : "",
              dialogue:
                typeof s.dialogue === "string" && s.dialogue.trim()
                  ? s.dialogue.trim()
                  : `Nội dung cảnh ${idx + 1} về ${topic}`,
              onScreenText:
                typeof s.onScreenText === "string" && s.onScreenText.trim()
                  ? s.onScreenText.trim()
                  : `Cảnh ${idx + 1}: ${topic.slice(0, 48)}`,
              imageUrl: "",
            };
          })
        : [
            {
              sceneNumber: 1,
              durationSec: 4,
              visualShot: "Cận cảnh vấn đề khách hàng gặp phải",
              dialogue: `Bạn có đang mất quá nhiều thời gian vì ${topic} mà vẫn chưa ra kết quả?`,
              onScreenText: `ĐỪNG BỎ QUA NẾU BẠN ĐANG LÀM ${topic.toUpperCase().slice(0, 28)}!`,
              imageUrl: "",
            },
            {
              sceneNumber: 2,
              durationSec: 6,
              visualShot: "So sánh cách làm cũ và giải pháp mới",
              dialogue: `Đa số mọi người thất bại vì làm theo cách cũ rời rạc. Đây là cách ${brandName} tối ưu gấp 3 lần hiệu quả.`,
              onScreenText: "Sai lầm 90% người mới mắc phải",
              imageUrl: "",
            },
            {
              sceneNumber: 3,
              durationSec: 6,
              visualShot: "Minh họa quy trình 3 bước thực tế",
              dialogue: `Chỉ cần áp dụng đúng 3 bước chuẩn hóa: xác định đúng đối tượng, tạo nội dung có giá trị thật và đo lường chuyển đổi mỗi ngày.`,
              onScreenText: "Quy trình 3 bước ra đơn thực tế",
              imageUrl: "",
            },
            {
              sceneNumber: 4,
              durationSec: 5,
              visualShot: "Màn hình kết quả & CTA",
              dialogue: `Bình luận ngay bên dưới hoặc nhấn link trong bio để nhận bộ hướng dẫn chi tiết từ ${brandName} hôm nay!`,
              onScreenText: "Bình luận ngay để nhận tài liệu miễn phí!",
              imageUrl: "",
            },
          ];

    return apiSuccess(
      {
        title:
          typeof out.title === "string" && out.title.trim()
            ? out.title.trim()
            : topic,
        brandName,
        platform,
        hookFirst3Seconds:
          typeof out.hookFirst3Seconds === "string"
            ? out.hookFirst3Seconds
            : scenes[0]?.onScreenText ?? "",
        caption:
          typeof out.caption === "string" && out.caption.trim()
            ? out.caption.trim()
            : `${topic} — Chia sẻ thực chiến từ ${brandName}.`,
        hashtags: Array.isArray(out.hashtags)
          ? out.hashtags.filter((h): h is string => typeof h === "string").slice(0, 10)
          : ["#marketing", "#tiktok", "#reels"],
        cta:
          typeof out.cta === "string" && out.cta.trim()
            ? out.cta.trim()
            : "Bình luận hoặc nhắn tin ngay để được tư vấn chi tiết!",
        scenes,
        executionStatus: execRes.execution.status,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
