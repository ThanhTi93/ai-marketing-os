import "server-only";
import crypto from "crypto";
import {
  assertSafeOutboundUrl,
  safeHttpsRequest,
} from "@/core/security/ssrf";
import {
  htmlToCleanMarkdown,
  isWordPressEndpoint,
} from "@/lib/html-to-markdown";
import { scrubExactSecrets } from "@/lib/logger";
import { resolveGoogleAccessToken } from "@/modules/integrations/google-oauth";
import type {
  AdapterConfig,
  IntegrationHealthResult,
  IntegrationPlatform,
  PlatformAdapter,
  PublishContentPayload,
  PublishExecutionResult,
} from "./types";

const ADAPTER_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 64 * 1024; // 64 KB cap against upstream OOM

function deriveCmsBlogTags(payload: PublishContentPayload): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  const pushTag = (raw: string) => {
    const cleaned = raw
      .replace(/^#+/, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (cleaned.length < 2 || cleaned.length > 40) return;
    if (seen.has(cleaned)) return;
    seen.add(cleaned);
    tags.push(cleaned);
  };

  for (const h of payload.hashtags) {
    if (tags.length >= 5) break;
    pushTag(h);
  }
  if (payload.seoMeta?.primaryKeyword && tags.length < 5) {
    pushTag(payload.seoMeta.primaryKeyword);
  }
  if (tags.length === 0 && payload.seoMeta?.slug) {
    const slugParts = payload.seoMeta.slug
      .split("-")
      .filter((w) => w.length >= 3)
      .slice(0, 3);
    if (slugParts.length > 0) pushTag(slugParts.join(" "));
  }
  return tags.slice(0, 5);
}

function composePostText(payload: PublishContentPayload): string {
  const parts = [
    payload.hook.trim(),
    payload.body.trim(),
    payload.cta.trim(),
    payload.hashtags.length > 0 ? payload.hashtags.join(" ") : "",
  ].filter(Boolean);
  return parts.join("\n\n");
}

function collectConfigSecrets(config: AdapterConfig): string[] {
  const list: string[] = [];
  const { accessToken, refreshToken, username, appPassword } = config.credentials;
  if (accessToken?.trim()) list.push(accessToken.trim());
  if (refreshToken?.trim()) list.push(refreshToken.trim());
  if (appPassword?.trim()) list.push(appPassword.trim());
  if (username?.trim() && appPassword?.trim()) {
    list.push(
      Buffer.from(`${username.trim()}:${appPassword.trim()}`).toString("base64"),
    );
  }
  return list;
}

function scrubAdapterText(text: string, config: AdapterConfig): string {
  return scrubExactSecrets(text, collectConfigSecrets(config));
}

function parseSafeExternalUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

async function readBoundedText(
  res: Response,
  maxBytes = MAX_RESPONSE_BYTES,
): Promise<string> {
  if (!res.body) {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        chunks.push(
          value.byteLength <= remaining ? value : value.subarray(0, remaining),
        );
        total += Math.min(value.byteLength, remaining);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = ADAPTER_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: "error",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function isTokenExpired(tokenExpiresAt: Date | null): boolean {
  return tokenExpiresAt !== null && tokenExpiresAt.getTime() <= Date.now();
}

function mockPublishResult(
  config: AdapterConfig,
  payload: PublishContentPayload,
): PublishExecutionResult {
  const fakeId = `mock_${config.platform}_${crypto.randomBytes(6).toString("hex")}`;
  return {
    ok: true,
    executionMode: "mock_sandbox",
    httpStatus: 200,
    externalPostId: fakeId,
    externalPostUrl: `sandbox://${config.platform}/${encodeURIComponent(config.accountIdentifier)}/${fakeId}`,
    summary: {
      sandbox: true,
      notice:
        "Chế độ MOCK_SANDBOX — Đã mô phỏng xuất bản thành công để kiểm thử luồng, KHÔNG đăng bài ra nền tảng thật.",
      title: payload.title,
      approvedVersion: payload.approvedVersion,
      charCount: composePostText(payload).length,
    },
  };
}

class FacebookPlatformAdapter implements PlatformAdapter {
  readonly platform = "facebook" as const;

  async checkHealth(config: AdapterConfig): Promise<IntegrationHealthResult> {
    const checkedAt = new Date();
    if (config.mode === "mock_sandbox") {
      return {
        healthStatus: "mock_sandbox",
        message: "Đang chạy chế độ MOCK_SANDBOX (chưa kết nối Meta Graph API thật).",
        checkedAt,
      };
    }
    if (isTokenExpired(config.tokenExpiresAt)) {
      return {
        healthStatus: "expired",
        message: "Page Access Token đã hết hạn. Vui lòng cập nhật OAuth token mới.",
        checkedAt,
      };
    }
    const token = config.credentials.accessToken?.trim();
    if (!token) {
      return {
        healthStatus: "disconnected",
        message: "Thiếu Page Access Token cho Facebook Page.",
        checkedAt,
      };
    }

    try {
      const pageId = encodeURIComponent(config.accountIdentifier);
      const res = await fetchWithTimeout(
        `https://graph.facebook.com/v21.0/${pageId}?fields=id,name`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (res.ok) {
        return {
          healthStatus: "healthy",
          httpStatus: res.status,
          message: "Kết nối Facebook Graph API v21 hợp lệ.",
          checkedAt,
        };
      }
      const errText = scrubAdapterText(
        (await readBoundedText(res)).slice(0, 300),
        config,
      );
      return {
        healthStatus: res.status === 401 ? "expired" : "degraded",
        httpStatus: res.status,
        message: `Meta Graph API trả về HTTP ${res.status}: ${errText}`,
        checkedAt,
      };
    } catch (err) {
      return {
        healthStatus: "degraded",
        message: scrubAdapterText(
          err instanceof Error ? err.message : "Lỗi kết nối Meta Graph API.",
          config,
        ),
        checkedAt,
      };
    }
  }

  async publish(
    config: AdapterConfig,
    payload: PublishContentPayload,
  ): Promise<PublishExecutionResult> {
    if (config.mode === "mock_sandbox") {
      return mockPublishResult(config, payload);
    }
    if (isTokenExpired(config.tokenExpiresAt)) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: "Facebook Page Access Token đã hết hạn.",
        summary: {},
      };
    }
    const token = config.credentials.accessToken?.trim();
    if (!token) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: "Thiếu Facebook Page Access Token.",
        summary: {},
      };
    }

    try {
      const pageId = encodeURIComponent(config.accountIdentifier);
      const res = await fetchWithTimeout(
        `https://graph.facebook.com/v21.0/${pageId}/feed`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ message: composePostText(payload) }),
        },
      );
      const text = await readBoundedText(res);
      if (!res.ok) {
        return {
          ok: false,
          executionMode: "live",
          httpStatus: res.status,
          errorMessage: scrubAdapterText(
            `Facebook Graph API lỗi HTTP ${res.status}: ${text.slice(0, 300)}`,
            config,
          ),
          summary: { httpStatus: res.status },
        };
      }
      const parsed = JSON.parse(text) as { id?: string };
      const postId = String(parsed.id ?? "");
      return {
        ok: Boolean(postId),
        executionMode: "live",
        httpStatus: res.status,
        externalPostId: postId || undefined,
        externalPostUrl: postId
          ? `https://www.facebook.com/${encodeURIComponent(postId)}`
          : undefined,
        errorMessage: postId ? undefined : "Facebook không trả về external post ID.",
        summary: { postId },
      };
    } catch (err) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: scrubAdapterText(
          err instanceof Error ? err.message : "Lỗi gọi Facebook Graph API.",
          config,
        ),
        summary: {},
      };
    }
  }
}

class TikTokPlatformAdapter implements PlatformAdapter {
  readonly platform = "tiktok" as const;

  async checkHealth(config: AdapterConfig): Promise<IntegrationHealthResult> {
    const checkedAt = new Date();
    if (config.mode === "mock_sandbox") {
      return {
        healthStatus: "mock_sandbox",
        message: "Đang chạy chế độ MOCK_SANDBOX (chưa kết nối TikTok Open API thật).",
        checkedAt,
      };
    }
    if (isTokenExpired(config.tokenExpiresAt)) {
      return {
        healthStatus: "expired",
        message: "TikTok OAuth Access Token đã hết hạn.",
        checkedAt,
      };
    }
    const token = config.credentials.accessToken?.trim();
    if (!token) {
      return {
        healthStatus: "disconnected",
        message: "Thiếu TikTok OAuth Access Token.",
        checkedAt,
      };
    }

    try {
      const res = await fetchWithTimeout(
        "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (res.ok) {
        return {
          healthStatus: "healthy",
          httpStatus: res.status,
          message: "Kết nối TikTok Open API v2 hợp lệ.",
          checkedAt,
        };
      }
      return {
        healthStatus: res.status === 401 ? "expired" : "degraded",
        httpStatus: res.status,
        message: `TikTok API trả về HTTP ${res.status}.`,
        checkedAt,
      };
    } catch (err) {
      return {
        healthStatus: "degraded",
        message: scrubAdapterText(
          err instanceof Error ? err.message : "Lỗi kết nối TikTok API.",
          config,
        ),
        checkedAt,
      };
    }
  }

  async publish(
    config: AdapterConfig,
    payload: PublishContentPayload,
  ): Promise<PublishExecutionResult> {
    if (config.mode === "mock_sandbox") {
      return mockPublishResult(config, payload);
    }
    if (!payload.mediaUrl) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage:
          "TikTok Live Publishing yêu cầu URL video hợp lệ (nội dung hiện chỉ là SCRIPT_ONLY — chưa có tệp video render).",
        summary: { assetStatus: "SCRIPT_ONLY" },
      };
    }

    const token = config.credentials.accessToken?.trim();
    if (!token || isTokenExpired(config.tokenExpiresAt)) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: "TikTok Access Token không hợp lệ hoặc đã hết hạn.",
        summary: {},
      };
    }

    try {
      const safeMediaUrl = assertSafeOutboundUrl(payload.mediaUrl);
      if (safeMediaUrl.protocol !== "https:") {
        return {
          ok: false,
          executionMode: "live",
          errorMessage: "URL video TikTok phải sử dụng HTTPS.",
          summary: {},
        };
      }

      const res = await fetchWithTimeout(
        "https://open.tiktokapis.com/v2/post/publish/video/init/",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=UTF-8",
          },
          body: JSON.stringify({
            post_info: {
              title: `${payload.title} ${payload.hashtags.join(" ")}`.slice(0, 150),
              privacy_level: "SELF_ONLY",
            },
            source_info: {
              source: "PULL_FROM_URL",
              video_url: safeMediaUrl.toString(),
            },
          }),
        },
      );
      const text = await readBoundedText(res);
      if (!res.ok) {
        return {
          ok: false,
          executionMode: "live",
          httpStatus: res.status,
          errorMessage: scrubAdapterText(
            `TikTok API lỗi HTTP ${res.status}: ${text.slice(0, 300)}`,
            config,
          ),
          summary: { httpStatus: res.status },
        };
      }
      const parsed = JSON.parse(text) as { data?: { publish_id?: string } };
      const publishId = parsed.data?.publish_id ?? "";
      return {
        ok: Boolean(publishId),
        executionMode: "live",
        httpStatus: res.status,
        externalPostId: publishId || undefined,
        errorMessage: publishId ? undefined : "TikTok không trả về publish_id.",
        summary: { publishId },
      };
    } catch (err) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: scrubAdapterText(
          err instanceof Error ? err.message : "Lỗi gọi TikTok Content Posting API.",
          config,
        ),
        summary: {},
      };
    }
  }
}

class WebsiteCmsPlatformAdapter implements PlatformAdapter {
  readonly platform = "website_cms" as const;

  private buildCmsAuthHeader(config: AdapterConfig): string | null {
    if (config.credentials.accessToken?.trim()) {
      return `Bearer ${config.credentials.accessToken.trim()}`;
    }
    if (
      config.credentials.username?.trim() &&
      config.credentials.appPassword?.trim()
    ) {
      const encoded = Buffer.from(
        `${config.credentials.username.trim()}:${config.credentials.appPassword.trim()}`,
      ).toString("base64");
      return `Basic ${encoded}`;
    }
    return null;
  }

  async checkHealth(config: AdapterConfig): Promise<IntegrationHealthResult> {
    const checkedAt = new Date();
    if (config.mode === "mock_sandbox") {
      return {
        healthStatus: "mock_sandbox",
        message: "Đang chạy chế độ MOCK_SANDBOX (chưa kết nối WordPress/CMS thật).",
        checkedAt,
      };
    }
    if (!config.endpointUrl) {
      return {
        healthStatus: "disconnected",
        message: "Thiếu Endpoint HTTPS của Website CMS.",
        checkedAt,
      };
    }
    const authHeader = this.buildCmsAuthHeader(config);
    if (!authHeader) {
      return {
        healthStatus: "disconnected",
        message: "Thiếu Bearer Token hoặc WordPress Application Password.",
        checkedAt,
      };
    }
    try {
      const res = await safeHttpsRequest(config.endpointUrl, {
        method: "GET",
        headers: { Authorization: authHeader },
        timeoutMs: ADAPTER_TIMEOUT_MS,
        maxResponseBytes: MAX_RESPONSE_BYTES,
      });
      return {
        healthStatus: res.ok ? "healthy" : res.status === 401 ? "expired" : "degraded",
        httpStatus: res.status,
        message: res.ok
          ? "Website CMS endpoint phản hồi bình thường."
          : `Website CMS trả về HTTP ${res.status}.`,
        checkedAt,
      };
    } catch (err) {
      return {
        healthStatus: "degraded",
        message: scrubAdapterText(
          err instanceof Error ? err.message : "Lỗi kết nối Website CMS.",
          config,
        ),
        checkedAt,
      };
    }
  }

  async publish(
    config: AdapterConfig,
    payload: PublishContentPayload,
  ): Promise<PublishExecutionResult> {
    if (config.mode === "mock_sandbox") {
      return mockPublishResult(config, payload);
    }
    if (!config.endpointUrl) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: "Thiếu HTTPS Endpoint của Website CMS.",
        summary: {},
      };
    }
    const authHeader = this.buildCmsAuthHeader(config);
    if (!authHeader) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: "Thiếu thông tin xác thực Website CMS.",
        summary: {},
      };
    }

    try {
      const updateTarget = payload.seoMeta?.cmsUpdateTarget;
      const isCmsCreate = Boolean(
        updateTarget &&
          updateTarget.action === "create" &&
          updateTarget.collection,
      );
      const isCmsUpdate = Boolean(
        !isCmsCreate &&
          updateTarget &&
          updateTarget.collection &&
          (updateTarget.targetId !== undefined || updateTarget.slug),
      );

      let method: "POST" | "PATCH" = "POST";
      let bodyStr: string;

      if (isCmsCreate && updateTarget) {
        method = "POST";
        const col = updateTarget.collection.trim().toLowerCase();
        let editedJson: Record<string, unknown> | null = null;
        try {
          const parsedBody = JSON.parse(payload.body.trim()) as unknown;
          if (
            parsedBody &&
            typeof parsedBody === "object" &&
            !Array.isArray(parsedBody)
          ) {
            editedJson = parsedBody as Record<string, unknown>;
          }
        } catch {
          // keep proposedData
        }
        const baseData: Record<string, unknown> = {
          ...(updateTarget.proposedData ?? {}),
          ...(editedJson ?? {}),
          ...(payload.extraCmsFields ?? {}),
        };
        delete baseData.id;
        delete baseData.created_at;
        delete baseData.id_author;
        if (payload.mediaUrl?.trim()) {
          const media = payload.mediaUrl.trim();
          if (col === "episodes" || "banner" in baseData) {
            baseData.banner = media;
          } else if ("imgUrl" in baseData) {
            baseData.imgUrl = media;
          } else if ("img_url" in baseData) {
            baseData.img_url = media;
          } else if ("image_url" in baseData) {
            baseData.image_url = media;
          } else if ("avatar_url" in baseData) {
            baseData.avatar_url = media;
          } else {
            baseData.thumbnail_url = media;
            baseData.imgUrl = media;
          }
        }
        bodyStr = JSON.stringify({
          collection: col,
          data: baseData,
        });
      } else if (isCmsUpdate && updateTarget) {
        method = "PATCH";
        const baseData: Record<string, unknown> = {
          ...(updateTarget.proposedData ?? {}),
          ...(payload.extraCmsFields ?? {}),
        };
        delete baseData.id;
        delete baseData.created_at;
        delete baseData.id_author;

        const col = updateTarget.collection.trim().toLowerCase();
        const isBlogCol =
          col === "blog_posts" || col === "posts" || col === "news";
        if (isBlogCol) {
          if (payload.title.trim()) baseData.title = payload.title.trim();
          const rawBody = payload.body
            .replace(/<h1[^>]*>[\s\S]*?<\/h1>\s*/gi, "")
            .trim();
          const formattedBody = isWordPressEndpoint(config.endpointUrl)
            ? rawBody
            : htmlToCleanMarkdown(rawBody);
          if (formattedBody) {
            if ("content" in baseData || !("body" in baseData)) {
              baseData.content = formattedBody;
            } else {
              baseData.body = formattedBody;
            }
          }
          if (payload.hook.trim() && "summary" in baseData) {
            baseData.summary = payload.hook.trim();
          }
          if (payload.seoMeta?.metaTitle?.trim()) {
            baseData.meta_title = payload.seoMeta.metaTitle.trim().slice(0, 160);
          }
          if (payload.seoMeta?.metaDescription?.trim()) {
            baseData.meta_description = payload.seoMeta.metaDescription
              .trim()
              .slice(0, 320);
          }
          const preservedSlug =
            updateTarget.slug?.trim() || payload.seoMeta?.slug?.trim();
          if (preservedSlug) {
            baseData.slug = preservedSlug;
          }
          const derivedTags = deriveCmsBlogTags(payload);
          if (derivedTags.length > 0) {
            baseData.tags = derivedTags;
          }
          if (payload.mediaUrl?.trim()) {
            baseData.thumbnail_url = payload.mediaUrl.trim();
            if ("og_image" in baseData) {
              baseData.og_image = payload.mediaUrl.trim();
            }
          }
        } else if (payload.mediaUrl?.trim()) {
          const media = payload.mediaUrl.trim();
          if (col === "episodes" || "banner" in baseData) {
            baseData.banner = media;
          } else if ("imgUrl" in baseData) {
            baseData.imgUrl = media;
          } else if ("img_url" in baseData) {
            baseData.img_url = media;
          } else if ("image_url" in baseData) {
            baseData.image_url = media;
          } else if ("thumbnail_url" in baseData) {
            baseData.thumbnail_url = media;
          } else {
            baseData.imgUrl = media;
          }
        }

        bodyStr = JSON.stringify({
          collection: col,
          ...(updateTarget.targetId !== undefined
            ? { id: updateTarget.targetId }
            : {}),
          ...(updateTarget.slug ? { slug: updateTarget.slug } : {}),
          data: baseData,
        });
      } else {
        const rawContent = composePostText(payload);
        const formattedContent = isWordPressEndpoint(config.endpointUrl)
          ? rawContent
          : htmlToCleanMarkdown(rawContent);
        const derivedTags = deriveCmsBlogTags(payload);
        bodyStr = JSON.stringify({
          title: payload.title,
          content: formattedContent,
          slug: payload.seoMeta?.slug || undefined,
          status: "publish",
          tags: derivedTags,
          ...(payload.mediaUrl?.trim()
            ? { thumbnail_url: payload.mediaUrl.trim() }
            : {}),
          meta: {
            ...(payload.seoMeta ?? {}),
            tags: derivedTags,
            ...(payload.mediaUrl?.trim()
              ? { ogImage: payload.mediaUrl.trim() }
              : {}),
          },
        });
      }

      const res = await safeHttpsRequest(config.endpointUrl, {
        method,
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(bodyStr)),
        },
        body: bodyStr,
        timeoutMs: ADAPTER_TIMEOUT_MS,
        maxResponseBytes: 1024 * 1024,
      });
      if (!res.ok) {
        return {
          ok: false,
          executionMode: "live",
          httpStatus: res.status,
          errorMessage: scrubAdapterText(
            `Website CMS lỗi HTTP ${res.status}: ${res.text.slice(0, 300)}`,
            config,
          ),
          summary: { httpStatus: res.status, method },
        };
      }
      let parsed: {
        id?: string | number;
        collection?: string;
        link?: string;
        url?: string;
        item?: { slug?: string };
      } = {};
      try {
        parsed = JSON.parse(res.text) as typeof parsed;
      } catch {
        const idMatch = /"id"\s*:\s*"([^"]+)"/.exec(res.text);
        const colMatch = /"collection"\s*:\s*"([^"]+)"/.exec(res.text);
        if (idMatch?.[1]) {
          parsed = { id: idMatch[1], collection: colMatch?.[1] };
        }
      }
      const postId = parsed.id !== undefined ? String(parsed.id) : "";
      // For custom CMS endpoints where legacy POST only accepts http(s) ogImage,
      // follow up with PATCH so uploaded lightweight data:image/webp thumbnails persist immediately!
      if (
        !isCmsUpdate &&
        !isCmsCreate &&
        postId &&
        payload.mediaUrl?.startsWith("data:image/") &&
        !isWordPressEndpoint(config.endpointUrl)
      ) {
        try {
          const patchBody = JSON.stringify({
            collection: "blog_posts",
            id: postId,
            data: {
              thumbnail_url: payload.mediaUrl,
              og_image: payload.mediaUrl,
            },
          });
          await safeHttpsRequest(config.endpointUrl, {
            method: "PATCH",
            headers: {
              Authorization: authHeader,
              "Content-Type": "application/json",
              "Content-Length": String(Buffer.byteLength(patchBody)),
            },
            body: patchBody,
            timeoutMs: ADAPTER_TIMEOUT_MS,
            maxResponseBytes: 1024 * 1024,
          });
        } catch {
          // Non-fatal: post was already created
        }
      }
      let safeUrl =
        parseSafeExternalUrl(parsed.link) ?? parseSafeExternalUrl(parsed.url);
      // If remote Website CMS returned a localhost URL (e.g. misconfigured NEXT_PUBLIC_SITE_URL on VPS)
      // while the CMS endpoint itself is a public domain, preserve the path on the real public origin.
      if (safeUrl && config.endpointUrl) {
        try {
          const parsedReturned = new URL(safeUrl);
          const parsedEndpoint = new URL(config.endpointUrl);
          const isReturnedLocal =
            parsedReturned.hostname === "localhost" ||
            parsedReturned.hostname === "127.0.0.1" ||
            parsedReturned.hostname === "0.0.0.0" ||
            parsedReturned.hostname === "::1";
          const isEndpointLocal =
            parsedEndpoint.hostname === "localhost" ||
            parsedEndpoint.hostname === "127.0.0.1" ||
            parsedEndpoint.hostname === "0.0.0.0" ||
            parsedEndpoint.hostname === "::1";
          if (isReturnedLocal && !isEndpointLocal) {
            safeUrl = parseSafeExternalUrl(
              `${parsedEndpoint.origin}${parsedReturned.pathname}${parsedReturned.search}${parsedReturned.hash}`,
            );
          }
        } catch {
          // ignore
        }
      }
      if (!safeUrl && config.endpointUrl) {
        try {
          const origin = new URL(config.endpointUrl).origin;
          const targetCol = (
            parsed.collection ||
            updateTarget?.collection ||
            "blog_posts"
          )
            .trim()
            .toLowerCase();
          const pathPrefix =
            targetCol === "blog_posts" ||
            targetCol === "posts" ||
            targetCol === "news"
              ? "/blog"
              : targetCol === "course_offers"
                ? "/courses"
                : `/${targetCol}`;
          if (parsed.item?.slug) {
            safeUrl = parseSafeExternalUrl(
              `${origin}${pathPrefix}/${parsed.item.slug}`,
            );
          } else if (isCmsCreate || isCmsUpdate) {
            safeUrl = parseSafeExternalUrl(`${origin}${pathPrefix}`);
          }
        } catch {
          // ignore
        }
      }
      return {
        ok: Boolean(postId),
        executionMode: "live",
        httpStatus: res.status,
        externalPostId: postId || undefined,
        externalPostUrl: safeUrl,
        errorMessage: postId ? undefined : "CMS không trả về ID bài viết.",
        summary: { postId, method, updatedExisting: isCmsUpdate },
      };
    } catch (err) {
      return {
        ok: false,
        executionMode: "live",
        errorMessage: scrubAdapterText(
          err instanceof Error ? err.message : "Lỗi xuất bản sang Website CMS.",
          config,
        ),
        summary: {},
      };
    }
  }
}

class GoogleAnalyticsSearchAdapter implements PlatformAdapter {
  constructor(public readonly platform: "ga4" | "gsc") {}

  async checkHealth(config: AdapterConfig): Promise<IntegrationHealthResult> {
    const checkedAt = new Date();
    if (config.mode === "mock_sandbox") {
      return {
        healthStatus: "mock_sandbox",
        message: `Đang chạy chế độ MOCK_SANDBOX cho ${this.platform.toUpperCase()} (sẵn sàng cho Phase 8 Analytics).`,
        checkedAt,
      };
    }
    try {
      const scope =
        this.platform === "gsc"
          ? "https://www.googleapis.com/auth/webmasters.readonly"
          : "https://www.googleapis.com/auth/analytics.readonly";
      const token = await resolveGoogleAccessToken(config.credentials, scope);
      if (!token) {
        if (isTokenExpired(config.tokenExpiresAt)) {
          return {
            healthStatus: "expired",
            message: `Google OAuth Token (${this.platform.toUpperCase()}) đã hết hạn.`,
            checkedAt,
          };
        }
        return {
          healthStatus: "disconnected",
          message: `Thiếu thông tin xác thực hợp lệ cho ${this.platform.toUpperCase()} (hỗ trợ Service Account JSON, Refresh Token hoặc Access Token).`,
          checkedAt,
        };
      }

      const rawSite = config.accountIdentifier.trim();
      const normalizedGscSite =
        rawSite.startsWith("http://") ||
        rawSite.startsWith("https://") ||
        rawSite.startsWith("sc-domain:")
          ? rawSite
          : `sc-domain:${rawSite.replace(/^\/+|\/+$/g, "")}`;

      const verifyUrl =
        this.platform === "gsc"
          ? `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(normalizedGscSite)}`
          : `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`;

      const res = await fetchWithTimeout(verifyUrl, {
        method: "GET",
        headers:
          this.platform === "gsc"
            ? { Authorization: `Bearer ${token}` }
            : undefined,
      });

      if (this.platform === "gsc" && res.status === 404) {
        const listRes = await fetchWithTimeout(
          "https://searchconsole.googleapis.com/webmasters/v3/sites",
          {
            method: "GET",
            headers: { Authorization: `Bearer ${token}` },
          },
        ).catch(() => null);
        if (listRes?.ok) {
          const listData = (await listRes.json().catch(() => null)) as {
            siteEntry?: Array<{ siteUrl?: string }>;
          } | null;
          const sites = (listData?.siteEntry ?? [])
            .map((s) => s.siteUrl)
            .filter((s): s is string => Boolean(s));
          if (sites.length > 0) {
            return {
              healthStatus: "degraded",
              httpStatus: 404,
              message: `Sai định dạng Site URL "${config.accountIdentifier}". Trong GSC của bạn đang có: ${sites.join(", ")} — hãy xóa và nhập đúng chuỗi đó!`,
              checkedAt,
            };
          }
        }
      }

      return {
        healthStatus: res.ok
          ? "healthy"
          : res.status === 401
            ? "expired"
            : "degraded",
        httpStatus: res.status,
        message: res.ok
          ? this.platform === "gsc"
            ? `Kết nối Google Search Console (${config.accountIdentifier}) hoạt động vĩnh viễn/hợp lệ!`
            : `Google OAuth (${this.platform.toUpperCase()}) đang hoạt động tốt.`
          : `Google API kiểm tra trả về HTTP ${res.status}.`,
        checkedAt,
      };
    } catch (err) {
      return {
        healthStatus: "degraded",
        message: scrubAdapterText(
          err instanceof Error ? err.message : "Lỗi kết nối Google API.",
          config,
        ),
        checkedAt,
      };
    }
  }
}

const ADAPTER_REGISTRY: Record<IntegrationPlatform, PlatformAdapter> = {
  facebook: new FacebookPlatformAdapter(),
  tiktok: new TikTokPlatformAdapter(),
  website_cms: new WebsiteCmsPlatformAdapter(),
  ga4: new GoogleAnalyticsSearchAdapter("ga4"),
  gsc: new GoogleAnalyticsSearchAdapter("gsc"),
};

export function getPlatformAdapter(
  platform: IntegrationPlatform,
): PlatformAdapter {
  return ADAPTER_REGISTRY[platform];
}
