import "server-only";
import crypto from "crypto";
import {
  assertSafeOutboundUrl,
  safeHttpsRequest,
} from "@/core/security/ssrf";
import { scrubExactSecrets } from "@/lib/logger";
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
      const bodyStr = JSON.stringify({
        title: payload.title,
        content: composePostText(payload),
        slug: payload.seoMeta?.slug || undefined,
        status: "publish",
        meta: payload.seoMeta ?? {},
      });
      const res = await safeHttpsRequest(config.endpointUrl, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(bodyStr)),
        },
        body: bodyStr,
        timeoutMs: ADAPTER_TIMEOUT_MS,
        maxResponseBytes: MAX_RESPONSE_BYTES,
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
          summary: { httpStatus: res.status },
        };
      }
      const parsed = JSON.parse(res.text) as {
        id?: string | number;
        link?: string;
        url?: string;
      };
      const postId = parsed.id !== undefined ? String(parsed.id) : "";
      const safeUrl =
        parseSafeExternalUrl(parsed.link) ?? parseSafeExternalUrl(parsed.url);
      return {
        ok: Boolean(postId),
        executionMode: "live",
        httpStatus: res.status,
        externalPostId: postId || undefined,
        externalPostUrl: safeUrl,
        errorMessage: postId ? undefined : "CMS không trả về ID bài viết.",
        summary: { postId },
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
    if (isTokenExpired(config.tokenExpiresAt)) {
      return {
        healthStatus: "expired",
        message: `Google OAuth Token (${this.platform.toUpperCase()}) đã hết hạn.`,
        checkedAt,
      };
    }
    const token = config.credentials.accessToken?.trim();
    if (!token) {
      return {
        healthStatus: "disconnected",
        message: `Thiếu Google OAuth Token cho ${this.platform.toUpperCase()}.`,
        checkedAt,
      };
    }
    try {
      const res = await fetchWithTimeout(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      return {
        healthStatus: res.ok
          ? "healthy"
          : res.status === 401
            ? "expired"
            : "degraded",
        httpStatus: res.status,
        message: res.ok
          ? `Google OAuth (${this.platform.toUpperCase()}) đang hoạt động tốt.`
          : `Google OAuth kiểm tra trả về HTTP ${res.status}.`,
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
