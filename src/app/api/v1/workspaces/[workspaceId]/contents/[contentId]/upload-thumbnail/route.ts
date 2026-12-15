import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { and, eq } from "drizzle-orm";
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
import { getDb } from "@/database";
import { platformIntegrations } from "@/database/schema";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import {
  getWorkspaceImagesDir,
  renderPostVisualImage,
  tryApplyWebsiteLogoBadge,
} from "@/modules/marketing/visual-renderer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; contentId: string }>;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "content:upload_thumbnail");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:write");

    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

    // Helper to resolve Website URL for real logo overlay (BusinessProfile -> active Website CMS integration)
    const resolveWebsiteUrl = async (): Promise<string | undefined> => {
      const kbRepo = new KnowledgeRepository();
      const bizProfile = await kbRepo
        .getBusinessProfile(workspaceId)
        .catch(() => null);
      let websiteUrl = bizProfile?.brand?.websiteUrl?.trim() || undefined;
      if (!websiteUrl) {
        try {
          const db = getDb();
          const [cmsInt] = await db
            .select({ endpointUrl: platformIntegrations.endpointUrl })
            .from(platformIntegrations)
            .where(
              and(
                eq(platformIntegrations.workspaceId, workspaceId),
                eq(platformIntegrations.platform, "website_cms"),
                eq(platformIntegrations.status, "active"),
              ),
            )
            .limit(1);
          if (cmsInt?.endpointUrl) {
            websiteUrl = new URL(cmsInt.endpointUrl).origin;
          }
        } catch {
          // ignore
        }
      }
      return websiteUrl;
    };

    // Mode 1: Free/Automatic AI Image Generation directly from Content Studio (without resetting approved status!)
    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => ({}))) as {
        title?: string;
        hook?: string;
        body?: string;
        cta?: string;
        visualPrompt?: string;
        applyLogo?: boolean;
      };
      const title = String(body.title ?? "").trim();
      if (!title) {
        throw new ValidationError("Thiếu tiêu đề bài viết để AI tạo ảnh.");
      }
      const applyLogo = body.applyLogo !== false;
      const websiteUrl = applyLogo ? await resolveWebsiteUrl() : undefined;
      const rendered = await renderPostVisualImage({
        workspaceId,
        channel: "website",
        title,
        hook: String(body.hook ?? ""),
        body: String(body.body ?? ""),
        cta: String(body.cta ?? ""),
        visualPrompt: String(body.visualPrompt ?? title),
        websiteUrl,
      });

      const wsDir = getWorkspaceImagesDir(workspaceId);
      const webpBuf = await fs.readFile(
        path.join(wsDir, `${rendered.imageId}.webp`),
      );
      const dataUri = `data:image/webp;base64,${webpBuf.toString("base64")}`;
      const sizeKb = Math.max(1, Math.round(webpBuf.byteLength / 1024));
      const logoApplied = rendered.imageNote.includes("Logo");

      return apiSuccess(
        {
          imageId: rendered.imageId,
          imageUrl: rendered.imageUrl,
          dataUri,
          sizeKb,
          width: rendered.width,
          height: rendered.height,
          logoApplied,
          imageNote: rendered.imageNote,
        },
        correlationId,
      );
    }

    // Mode 2: Manual PC file upload -> resize 1200x675 WebP + optional Website logo
    const formData = await request.formData();
    const file = formData.get("file");
    const applyLogo = String(formData.get("applyLogo") ?? "true") !== "false";

    if (!(file instanceof File)) {
      throw new ValidationError("Vui lòng chọn file ảnh (PNG, JPG hoặc WebP).");
    }
    if (file.size < 256 || file.size > MAX_UPLOAD_BYTES) {
      throw new ValidationError(
        "Kích thước ảnh không hợp lệ (tối đa 10 MB).",
      );
    }

    const rawBuf = Buffer.from(await file.arrayBuffer());
    try {
      await sharp(rawBuf).metadata();
    } catch {
      throw new ValidationError(
        "File tải lên không phải ảnh hợp lệ (chỉ hỗ trợ PNG, JPG, WebP).",
      );
    }

    // Preserve exact original aspect ratio (never crop portrait/square/landscape uploads);
    // only downscale if larger than 1200px on the longest side & compress to lightweight WebP.
    let webpBuf = await sharp(rawBuf)
      .rotate()
      .resize({
        width: 1200,
        height: 1200,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();

    const outMeta = await sharp(webpBuf).metadata();
    const outWidth = outMeta.width ?? 1200;
    const outHeight = outMeta.height ?? 675;

    let logoApplied = false;
    if (applyLogo) {
      const websiteUrl = await resolveWebsiteUrl();
      if (websiteUrl) {
        const logoRes = await tryApplyWebsiteLogoBadge({
          baseBuffer: webpBuf,
          width: outWidth,
          websiteUrl,
        });
        if (logoRes.applied) {
          webpBuf = await sharp(logoRes.buffer)
            .webp({ quality: 80, effort: 4 })
            .toBuffer();
          logoApplied = true;
        }
      }
    }

    // If still > 260 KB, tighten quality slightly to keep payload lightweight
    if (webpBuf.byteLength > 260 * 1024) {
      webpBuf = await sharp(webpBuf)
        .webp({ quality: 68, effort: 5 })
        .toBuffer();
    }

    const wsDir = getWorkspaceImagesDir(workspaceId);
    await fs.mkdir(wsDir, { recursive: true });
    const imageId = `img_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    await fs.writeFile(path.join(wsDir, `${imageId}.webp`), webpBuf);

    const imageUrl = `/api/v1/workspaces/${workspaceId}/content-images/${imageId}`;
    const dataUri = `data:image/webp;base64,${webpBuf.toString("base64")}`;
    const sizeKb = Math.max(1, Math.round(webpBuf.byteLength / 1024));

    return apiSuccess(
      {
        imageId,
        imageUrl,
        dataUri,
        sizeKb,
        width: outWidth,
        height: outHeight,
        logoApplied,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
