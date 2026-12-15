import { NextRequest } from "next/server";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { assertSafeOutboundUrlWithDns } from "@/core/security/ssrf";
import {
  fetchWebsiteCmsCollections,
  resolveWebsiteCmsMediaAuth,
  type CmsMediaFieldSpec,
} from "@/modules/integrations/website-cms-write";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_DIRECT_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per file via proxy (larger videos use presign)

/**
 * GET /api/v1/workspaces/:workspaceId/contents/:contentId/cms-media?integrationId=...&collection=...
 * Reads schema-driven mediaFields declared by the connected Website CMS (backward-compatible for legacy sites).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ workspaceId: string; contentId: string }> },
) {
  const correlationId = extractCorrelationId(request);
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    const { searchParams } = new URL(request.url);
    const integrationId = searchParams.get("integrationId")?.trim() ?? "";
    const collection = (searchParams.get("collection")?.trim() || "blog_posts").toLowerCase();

    if (!integrationId) {
      return apiSuccess(
        {
          supportsWebsiteMediaApi: false,
          mediaFields: [] as CmsMediaFieldSpec[],
        },
        correlationId,
      );
    }

    const synced = await fetchWebsiteCmsCollections({
      workspaceId,
      integrationId,
    });

    const schemaForCol = synced.collectionSchemas?.[collection];
    const supportsWebsiteMediaApi = Boolean(
      synced.mediaEndpoint || schemaForCol?.mediaEndpoint,
    );

    return apiSuccess(
      {
        siteName: synced.siteName,
        collection,
        supportsWebsiteMediaApi,
        mediaFields: schemaForCol ? schemaForCol.mediaFields : null,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}

/**
 * POST /api/v1/workspaces/:workspaceId/contents/:contentId/cms-media
 * Universal Website CMS Media Proxy:
 * - JSON { mode: "presign", integrationId, collection, fieldKey, filename, contentType } -> requests presigned URL from website
 * - multipart/form-data { file, integrationId, collection, fieldKey } -> forwards file to website's /api/cms/media
 *   so the website's own backend uploads to its storage (R2/S3/Cloudinary/Supabase/VPS) and returns a public URL.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ workspaceId: string; contentId: string }> },
) {
  const correlationId = extractCorrelationId(request);
  try {
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:write");

    const ct = request.headers.get("content-type") ?? "";

    // Mode 1: Presign request for large video / file direct upload
    if (ct.includes("application/json")) {
      const body = (await request.json().catch(() => ({}))) as {
        integrationId?: string;
        collection?: string;
        fieldKey?: string;
        filename?: string;
        contentType?: string;
      };
      const integrationId = String(body.integrationId ?? "").trim();
      const filename = String(body.filename ?? "").trim();
      if (!integrationId || !filename) {
        throw new ValidationError("Thiếu integrationId hoặc tên file.");
      }

      const { mediaEndpointUrl, authHeader } = await resolveWebsiteCmsMediaAuth(
        workspaceId,
        integrationId,
      );
      const safe = await assertSafeOutboundUrlWithDns(mediaEndpointUrl);

      const upstream = await fetch(safe.url.toString(), {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: "presign",
          filename,
          contentType: body.contentType || "video/mp4",
          collection: body.collection || "general",
          fieldKey: body.fieldKey || "",
        }),
        signal: AbortSignal.timeout(20_000),
      });

      const text = await upstream.text();
      if (!upstream.ok) {
        throw new ValidationError(
          `Website CMS từ chối cấp link upload (HTTP ${upstream.status}): ${text.slice(0, 180)}`,
        );
      }
      const parsed = JSON.parse(text) as {
        presignedUrl?: string;
        url?: string;
        publicUrl?: string;
        key?: string;
      };
      if (!parsed.presignedUrl || !(parsed.url || parsed.publicUrl)) {
        throw new ValidationError(
          "Website CMS không trả về presignedUrl/publicUrl hợp lệ.",
        );
      }
      return apiSuccess(
        {
          mode: "presign",
          presignedUrl: parsed.presignedUrl,
          url: parsed.url || parsed.publicUrl,
          key: parsed.key,
        },
        correlationId,
      );
    }

    // Mode 2: Multipart direct file forward to Website's /api/cms/media
    const formData = await request.formData();
    const file = formData.get("file");
    const integrationId = String(formData.get("integrationId") ?? "").trim();
    const collection = String(formData.get("collection") ?? "general").trim();
    const fieldKey = String(formData.get("fieldKey") ?? "").trim();

    if (!integrationId) {
      throw new ValidationError("Thiếu integrationId của Website CMS.");
    }
    if (!(file instanceof File)) {
      throw new ValidationError("Thiếu file media cần tải lên.");
    }
    if (file.size < 64 || file.size > MAX_DIRECT_UPLOAD_BYTES) {
      throw new ValidationError(
        "File gửi trực tiếp tối đa 25 MB (video lớn hơn hãy dùng chế độ Pre-signed hoặc dán link CDN).",
      );
    }

    const { mediaEndpointUrl, authHeader } = await resolveWebsiteCmsMediaAuth(
      workspaceId,
      integrationId,
    );
    const safe = await assertSafeOutboundUrlWithDns(mediaEndpointUrl);

    const outForm = new FormData();
    outForm.append("file", file, file.name || "media.webp");
    outForm.append("collection", collection);
    outForm.append("fieldKey", fieldKey);

    const upstream = await fetch(safe.url.toString(), {
      method: "POST",
      headers: {
        Authorization: authHeader,
      },
      body: outForm,
      signal: AbortSignal.timeout(45_000),
    });

    const text = await upstream.text();
    if (!upstream.ok) {
      throw new ValidationError(
        `Website CMS lỗi khi lưu media (HTTP ${upstream.status}): ${text.slice(0, 180)}`,
      );
    }

    const parsed = JSON.parse(text) as {
      url?: string;
      publicUrl?: string;
      secure_url?: string;
      key?: string;
    };
    const finalUrl = parsed.url || parsed.publicUrl || parsed.secure_url || "";
    if (!finalUrl) {
      throw new ValidationError("Website CMS không trả về URL ảnh/video sau khi lưu.");
    }

    return apiSuccess(
      {
        mode: "direct",
        url: finalUrl,
        key: parsed.key,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
