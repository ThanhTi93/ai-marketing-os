import { reportAgentHandoff } from "@/core/agent-engine/live-telemetry";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { renderVerticalMp4Video } from "@/modules/video-studio/renderer";
import { renderVideoSchema } from "@/modules/video-studio/schemas";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/videos/render
 * Renders a real 1080x1920 9:16 MP4 video with Vietnamese TTS voiceover,
 * CapCut-style bold subtitles, and Ken Burns motion via FFmpeg + Sharp.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "videos:render");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const rawBody = await parseJsonBody(request);
    const parsed = renderVideoSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Dữ liệu dựng video không hợp lệ.",
      );
    }

    const targetManagerSlug =
      parsed.data.platform === "tiktok" ? "tiktok-manager" : "facebook-manager";
    const targetManagerName =
      parsed.data.platform === "tiktok"
        ? "AI TikTok Manager"
        : "AI Facebook Manager";

    reportAgentHandoff({
      workspaceId,
      fromSlug: "video-creator",
      fromName: "AI Video Creator",
      toSlug: targetManagerSlug,
      toName: targetManagerName,
      type: "handoff",
      message: `🎬 Đang dựng video .MP4 9:16 "${parsed.data.title.slice(0, 50)}" (${parsed.data.scenes.length} cảnh + giọng đọc tiếng Việt)...`,
    });

    const record = await renderVerticalMp4Video({
      workspaceId,
      input: parsed.data,
    });

    reportAgentHandoff({
      workspaceId,
      fromSlug: "video-creator",
      fromName: "AI Video Creator",
      toSlug: targetManagerSlug,
      toName: targetManagerName,
      type: "approve",
      message: `✅ Đã xuất xong video .MP4 (${record.durationSec}s, ${(record.fileSizeBytes / 1024 / 1024).toFixed(1)} MB) sẵn sàng đăng!`,
    });

    await recordAuditLog({
      workspaceId,
      actorType: access.actor.type === "user" ? "user" : "service",
      actorId:
        access.actor.type === "user"
          ? access.actor.userId
          : access.actor.serviceAccountId,
      action: "video_studio.mp4_rendered",
      resourceType: "rendered_video",
      resourceId: record.id,
      correlationId,
      metadata: {
        platform: record.platform,
        durationSec: record.durationSec,
        sceneCount: record.sceneCount,
        hasVoiceover: record.hasVoiceover,
      },
    });

    return apiSuccess(
      {
        video: {
          ...record,
          videoUrl: `/api/v1/workspaces/${workspaceId}/videos/${record.id}/file`,
        },
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
