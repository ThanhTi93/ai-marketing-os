import fs from "fs/promises";
import path from "path";
import { apiError, extractCorrelationId } from "@/core/errors/api-response";
import { NotFoundError, ValidationError } from "@/core/errors/app-error";
import { requireWorkspaceAccess } from "@/core/security/guard";
import { getWorkspaceImagesDir } from "@/modules/marketing/visual-renderer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; imageId: string }>;
}

const SAFE_IMAGE_ID = /^img_[0-9]+_[a-f0-9]+$/;

/**
 * GET /api/v1/workspaces/[workspaceId]/content-images/[imageId]
 * Streams the rendered PNG visual banner or thumbnail for a workspace content item.
 */
export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    const { workspaceId, imageId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    if (!SAFE_IMAGE_ID.test(imageId)) {
      throw new ValidationError("Mã hình ảnh không hợp lệ.");
    }

    const url = new URL(request.url);
    const download = url.searchParams.get("download") === "1";

    const wsDir = getWorkspaceImagesDir(workspaceId);
    let ext: "webp" | "png" = "webp";
    let buf: Buffer;
    try {
      buf = await fs.readFile(path.join(wsDir, `${imageId}.webp`));
    } catch {
      try {
        buf = await fs.readFile(path.join(wsDir, `${imageId}.png`));
        ext = "png";
      } catch {
        throw new NotFoundError("Không tìm thấy tệp hình ảnh trong workspace này.");
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": ext === "webp" ? "image/webp" : "image/png",
      "Content-Length": String(buf.length),
      "Cache-Control": "private, max-age=86400",
    };
    if (download) {
      headers["Content-Disposition"] = `attachment; filename="${imageId}.${ext}"`;
    }

    return new Response(new Uint8Array(buf), {
      status: 200,
      headers,
    });
  } catch (error) {
    return apiError(error, correlationId);
  }
}
