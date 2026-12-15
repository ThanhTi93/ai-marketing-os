import fs from "fs/promises";
import path from "path";
import { apiError, extractCorrelationId } from "@/core/errors/api-response";
import { NotFoundError, ValidationError } from "@/core/errors/app-error";
import { requireWorkspaceAccess } from "@/core/security/guard";
import { getWorkspaceVideosDir } from "@/modules/video-studio/renderer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; videoId: string }>;
}

const SAFE_VIDEO_ID = /^vid_[0-9]+_[a-f0-9]+$/;

/**
 * GET /api/v1/workspaces/[workspaceId]/videos/[videoId]/file
 * Streams the rendered 9:16 `.mp4` video (or `.srt` subtitle when `?format=srt`).
 */
export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    const { workspaceId, videoId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    if (!SAFE_VIDEO_ID.test(videoId)) {
      throw new ValidationError("Mã video không hợp lệ.");
    }

    const url = new URL(request.url);
    const format = url.searchParams.get("format") === "srt" ? "srt" : "mp4";
    const download = url.searchParams.get("download") === "1";

    const wsDir = getWorkspaceVideosDir(workspaceId);
    const filePath = path.join(wsDir, `${videoId}.${format}`);

    let buf: Buffer;
    try {
      buf = await fs.readFile(filePath);
    } catch {
      throw new NotFoundError("Không tìm thấy tệp video trong workspace này.");
    }

    const contentType =
      format === "srt" ? "text/plain; charset=utf-8" : "video/mp4";
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": String(buf.length),
      "Cache-Control": "private, max-age=3600",
    };
    if (download) {
      headers["Content-Disposition"] =
        `attachment; filename="${videoId}.${format}"`;
    }

    return new Response(new Uint8Array(buf), {
      status: 200,
      headers,
    });
  } catch (error) {
    return apiError(error, correlationId);
  }
}
