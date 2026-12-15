import "server-only";
import http from "http";
import https from "https";
import net from "net";
import { assertSafeOutboundUrlWithDns } from "@/core/security/ssrf";

export type ChannelSourceType = "website" | "facebook" | "tiktok";

export interface ScannedUrlResult {
  sourceType: ChannelSourceType;
  url: string;
  finalUrl: string;
  status: "ok" | "blocked" | "error";
  httpStatus?: number;
  title: string;
  siteName: string;
  description: string;
  headings: string[];
  excerpt: string;
  note: string;
}

export interface BusinessProfileSuggestion {
  name: string;
  tagline: string;
  industry: string;
  websiteUrl: string;
  description: string;
  usp: string;
  brandVoice: string;
  knowledgeDocTitle: string;
  knowledgeDocContent: string;
}

const MAX_HTML_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 12_000;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    });
}

function cleanText(raw: string): string {
  return decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
}

function extractMetaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`,
      "i",
    ),
  ];
  for (const re of patterns) {
    const match = re.exec(html);
    if (match?.[1]) {
      const value = cleanText(match[1]);
      if (value) return value;
    }
  }
  return "";
}

export function extractSignalsFromHtml(html: string): {
  title: string;
  siteName: string;
  description: string;
  headings: string[];
  excerpt: string;
} {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const ogTitle = extractMetaContent(html, "og:title");
  const rawTitle = ogTitle || (titleMatch?.[1] ? cleanText(titleMatch[1]) : "");
  const siteName = extractMetaContent(html, "og:site_name");
  const description =
    extractMetaContent(html, "description") ||
    extractMetaContent(html, "og:description");

  const headings: string[] = [];
  const headingRe = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let hMatch: RegExpExecArray | null;
  while ((hMatch = headingRe.exec(html)) !== null && headings.length < 15) {
    const text = cleanText(hMatch[1]!.replace(/<[^>]+>/g, " "));
    if (text.length >= 3 && text.length <= 160 && !headings.includes(text)) {
      headings.push(text);
    }
  }

  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const excerpt = cleanText(stripped).slice(0, 6000);

  return {
    title: rawTitle.slice(0, 200),
    siteName: siteName.slice(0, 120),
    description: description.slice(0, 600),
    headings,
    excerpt,
  };
}

export function isBlockedOrLoginWall(params: {
  sourceType: ChannelSourceType;
  httpStatus: number;
  title: string;
  excerpt: string;
}): string | null {
  if (params.httpStatus === 401 || params.httpStatus === 403 || params.httpStatus === 429) {
    return `Nền tảng trả về HTTP ${params.httpStatus} (chặn đọc tự động).`;
  }
  const combined = `${params.title} ${params.excerpt.slice(0, 600)}`.toLowerCase();
  if (
    params.sourceType === "facebook" &&
    /(log in or sign up|đăng nhập hoặc đăng ký|log into facebook|you must log in)/i.test(
      combined,
    )
  ) {
    return "Facebook yêu cầu đăng nhập để đọc nội dung Page này. Bạn có thể kết nối Page qua Meta API tại /social-accounts hoặc dán mô tả ngắn vào Kho Tri Thức.";
  }
  if (
    params.sourceType === "tiktok" &&
    /(verify to continue|captcha|log in to tiktok|couldn't find this account)/i.test(
      combined,
    )
  ) {
    return "TikTok chặn truy cập tự động (anti-bot/đăng nhập). Hệ thống vẫn lưu link kênh và bạn có thể dán mô tả ngắn hoặc nối TikTok API tại /social-accounts.";
  }
  return null;
}

async function fetchPublicHtmlSafely(
  rawUrl: string,
  redirectsLeft = MAX_REDIRECTS,
): Promise<{ finalUrl: string; status: number; body: string }> {
  const resolved = await assertSafeOutboundUrlWithDns(rawUrl);
  const isHttps = resolved.url.protocol === "https:";
  const hostname = resolved.url.hostname.replace(/^\[|\]$/g, "");
  const client = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (
      err: Error | null,
      res?: { finalUrl: string; status: number; body: string },
    ) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(res!);
    };

    const req = client.request(
      {
        protocol: resolved.url.protocol,
        hostname,
        port: resolved.url.port
          ? Number(resolved.url.port)
          : isHttps
            ? 443
            : 80,
        path: `${resolved.url.pathname}${resolved.url.search}`,
        method: "GET",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; AIMarketingOSBot/1.0; +https://localhost)",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
        },
        servername: isHttps && !net.isIP(hostname) ? hostname : undefined,
        lookup: (_host, opts, cb) => {
          if (typeof opts === "object" && opts !== null && opts.all) {
            (
              cb as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: Array<{ address: string; family: number }>,
              ) => void
            )(null, [{ address: resolved.address, family: resolved.family }]);
            return;
          }
          cb(null, resolved.address, resolved.family);
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (
          status >= 300 &&
          status < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          try {
            const nextUrl = new URL(
              res.headers.location,
              resolved.url.toString(),
            ).toString();
            fetchPublicHtmlSafely(nextUrl, redirectsLeft - 1)
              .then((r) => finish(null, r))
              .catch((e) => finish(e instanceof Error ? e : new Error(String(e))));
          } catch {
            finish(new Error("URL chuyển hướng không hợp lệ."));
          }
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          if (total < MAX_HTML_BYTES) {
            const remain = MAX_HTML_BYTES - total;
            chunks.push(
              chunk.length <= remain ? chunk : chunk.subarray(0, remain),
            );
            total += Math.min(chunk.length, remain);
          }
        });
        res.on("end", () => {
          finish(null, {
            finalUrl: resolved.url.toString(),
            status,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
        res.on("error", (err) => finish(err));
      },
    );

    req.setTimeout(FETCH_TIMEOUT_MS, () => {
      req.destroy(new Error(`Quá thời gian kết nối (${FETCH_TIMEOUT_MS}ms).`));
    });
    req.on("error", (err) => finish(err));
    req.end();
  });
}

export async function scanPublicChannelUrl(
  sourceType: ChannelSourceType,
  rawUrl: string,
): Promise<ScannedUrlResult> {
  const normalizedUrl = /^https?:\/\//i.test(rawUrl.trim())
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;

  try {
    const res = await fetchPublicHtmlSafely(normalizedUrl);
    const signals = extractSignalsFromHtml(res.body);
    const blockedReason = isBlockedOrLoginWall({
      sourceType,
      httpStatus: res.status,
      title: signals.title,
      excerpt: signals.excerpt,
    });

    if (blockedReason) {
      return {
        sourceType,
        url: normalizedUrl,
        finalUrl: res.finalUrl,
        status: "blocked",
        httpStatus: res.status,
        title: signals.title,
        siteName: signals.siteName,
        description: signals.description,
        headings: signals.headings.slice(0, 6),
        excerpt: "",
        note: blockedReason,
      };
    }

    if (res.status < 200 || res.status >= 400) {
      return {
        sourceType,
        url: normalizedUrl,
        finalUrl: res.finalUrl,
        status: "error",
        httpStatus: res.status,
        title: "",
        siteName: "",
        description: "",
        headings: [],
        excerpt: "",
        note: `Không thể đọc trang (HTTP ${res.status}).`,
      };
    }

    return {
      sourceType,
      url: normalizedUrl,
      finalUrl: res.finalUrl,
      status: "ok",
      httpStatus: res.status,
      title: signals.title,
      siteName: signals.siteName,
      description: signals.description,
      headings: signals.headings,
      excerpt: signals.excerpt,
      note: "Đọc thành công dữ liệu công khai từ đường dẫn.",
    };
  } catch (err) {
    return {
      sourceType,
      url: normalizedUrl,
      finalUrl: normalizedUrl,
      status: "error",
      title: "",
      siteName: "",
      description: "",
      headings: [],
      excerpt: "",
      note:
        err instanceof Error
          ? err.message
          : "Không thể kết nối tới đường dẫn này.",
    };
  }
}

export function synthesizeBusinessProfileSuggestion(
  results: ScannedUrlResult[],
): BusinessProfileSuggestion {
  const website = results.find((r) => r.sourceType === "website");
  const facebook = results.find((r) => r.sourceType === "facebook");
  const tiktok = results.find((r) => r.sourceType === "tiktok");
  const primary =
    (website?.status === "ok" ? website : null) ??
    results.find((r) => r.status === "ok") ??
    website ??
    results[0];

  const derivedBrandName =
    primary?.siteName ||
    primary?.title.split(/[-|–—:]/)[0]?.trim() ||
    (primary
      ? new URL(primary.finalUrl).hostname.replace(/^www\./, "").split(".")[0] ??
        ""
      : "");

  const tagline =
    primary?.title && primary.title !== derivedBrandName
      ? primary.title.slice(0, 140)
      : primary?.headings[0]?.slice(0, 140) ?? "";

  const descriptions = results
    .filter((r) => r.status === "ok" && r.description)
    .map((r) => `[${r.sourceType.toUpperCase()}] ${r.description}`);

  const allHeadings = results
    .filter((r) => r.status === "ok")
    .flatMap((r) => r.headings)
    .slice(0, 12);

  const channelLinksBlock = [
    website ? `- Website: ${website.finalUrl}` : null,
    facebook ? `- Facebook Page: ${facebook.finalUrl}` : null,
    tiktok ? `- TikTok: ${tiktok.finalUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const combinedDescription = [
    descriptions.join("\n"),
    allHeadings.length > 0
      ? `Các chủ đề / sản phẩm nổi bật: ${allHeadings.slice(0, 8).join("; ")}.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 2000);

  const knowledgeSections = results.map((r) => {
    if (r.status !== "ok") {
      return `## Kênh ${r.sourceType.toUpperCase()} (${r.finalUrl})\n- Trạng thái quét: ${r.note}`;
    }
    return [
      `## Kênh ${r.sourceType.toUpperCase()} (${r.finalUrl})`,
      r.title ? `- Tiêu đề: ${r.title}` : null,
      r.description ? `- Mô tả: ${r.description}` : null,
      r.headings.length > 0
        ? `- Các mục chính:\n${r.headings.map((h) => `  • ${h}`).join("\n")}`
        : null,
      r.excerpt ? `- Nội dung trích xuất:\n${r.excerpt.slice(0, 3500)}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  });

  const knowledgeDocContent = [
    `# Dữ liệu tổng hợp tự động từ kênh của ${derivedBrandName || "Doanh nghiệp"}`,
    `## Danh sách kênh chính thức\n${channelLinksBlock}`,
    ...knowledgeSections,
  ]
    .join("\n\n")
    .slice(0, 18000);

  return {
    name: derivedBrandName.slice(0, 120),
    tagline,
    industry: "",
    websiteUrl: website?.finalUrl ?? "",
    description: combinedDescription,
    usp: allHeadings.slice(0, 3).join(" • ").slice(0, 400),
    brandVoice:
      "Tự nhiên, nhất quán với nội dung Website & MXH hiện tại, rõ ràng giá trị cho khách hàng.",
    knowledgeDocTitle: `Hồ sơ kênh tự động — ${derivedBrandName || "Website & MXH"}`,
    knowledgeDocContent,
  };
}
