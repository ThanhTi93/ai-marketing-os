import "server-only";
import { safeHttpsRequest } from "@/core/security/ssrf";
import { scanPublicChannelUrl, type ScannedUrlResult } from "./url-analyzer";

export interface SitemapDiscoveryResult {
  websiteUrl: string;
  sitemapUrl: string | null;
  discoveredUrls: string[];
  note: string;
}

export interface SitemapCrawlSummary {
  websiteUrl: string;
  discoveredUrls: string[];
  scannedPages: ScannedUrlResult[];
  documentTitle: string;
  documentContent: string;
  sourceKey: string;
}

const IGNORED_EXTENSIONS =
  /\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|mp4|mp3|css|js|xml|json|woff2?|ttf)(\?|$)/i;

/**
 * Parses URLs from a standard XML sitemap (`<loc>...</loc>`) or sitemapindex.
 */
export function parseSitemapXmlUrls(xml: string, maxUrls = 60): {
  isIndex: boolean;
  urls: string[];
} {
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  const urls: string[] = [];
  const seen = new Set<string>();
  const locRe = /<loc>\s*([\s\S]*?)\s*<\/loc>/gi;
  let match: RegExpExecArray | null;

  while ((match = locRe.exec(xml)) !== null && urls.length < maxUrls) {
    const raw = (match[1] ?? "")
      .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1")
      .replace(/&amp;/gi, "&")
      .trim();
    if (!raw || !/^https?:\/\//i.test(raw)) continue;
    if (!isIndex && IGNORED_EXTENSIONS.test(raw)) continue;
    if (!seen.has(raw)) {
      seen.add(raw);
      urls.push(raw);
    }
  }

  return { isIndex, urls };
}

/**
 * Fallback: extracts same-origin internal links from homepage HTML when `/sitemap.xml` is unavailable.
 */
export function extractInternalLinksFromHtml(
  html: string,
  baseUrl: string,
  maxUrls = 30,
): string[] {
  let origin: string;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return [];
  }

  const urls: string[] = [];
  const seen = new Set<string>();
  const hrefRe = /<a[^>]+href=["']([^"'#]+)["']/gi;
  let match: RegExpExecArray | null;

  while ((match = hrefRe.exec(html)) !== null && urls.length < maxUrls) {
    const href = (match[1] ?? "").trim();
    if (!href || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) {
      continue;
    }
    try {
      const resolved = new URL(href, origin);
      if (resolved.origin !== origin) continue;
      if (IGNORED_EXTENSIONS.test(resolved.pathname)) continue;
      const clean = `${resolved.origin}${resolved.pathname.replace(/\/+$/, "") || "/"}`;
      if (!seen.has(clean)) {
        seen.add(clean);
        urls.push(clean);
      }
    } catch {
      // skip malformed href
    }
  }

  return urls;
}

/**
 * Safely discovers website URLs via `/sitemap.xml` (supporting 1-level nested `<sitemapindex>`),
 * falling back to homepage internal links when sitemap is absent.
 */
export async function discoverWebsiteSitemapUrls(
  websiteUrl: string,
  maxUrls = 30,
): Promise<SitemapDiscoveryResult> {
  let origin: string;
  try {
    origin = new URL(websiteUrl).origin;
  } catch {
    return {
      websiteUrl,
      sitemapUrl: null,
      discoveredUrls: [],
      note: "URL website không hợp lệ.",
    };
  }

  const candidateSitemaps = [
    `${origin}/sitemap.xml`,
    `${origin}/sitemap_index.xml`,
  ];

  for (const smUrl of candidateSitemaps) {
    try {
      const res = await safeHttpsRequest(smUrl, {
        method: "GET",
        headers: {
          "User-Agent": "AIMarketingOS-SitemapBot/2.0",
          Accept: "application/xml, text/xml;q=0.9",
        },
        timeoutMs: 10_000,
        maxResponseBytes: 256 * 1024,
      });

      if (!res.ok || !res.text.includes("<loc>")) continue;

      const parsed = parseSitemapXmlUrls(res.text, maxUrls);
      if (parsed.isIndex && parsed.urls.length > 0) {
        const childUrls: string[] = [];
        const seen = new Set<string>();
        for (const childSm of parsed.urls.slice(0, 3)) {
          try {
            const childRes = await safeHttpsRequest(childSm, {
              method: "GET",
              headers: { "User-Agent": "AIMarketingOS-SitemapBot/2.0" },
              timeoutMs: 8_000,
              maxResponseBytes: 256 * 1024,
            });
            if (childRes.ok) {
              const childParsed = parseSitemapXmlUrls(childRes.text, maxUrls);
              for (const u of childParsed.urls) {
                if (!seen.has(u) && childUrls.length < maxUrls) {
                  seen.add(u);
                  childUrls.push(u);
                }
              }
            }
          } catch {
            // continue to next child sitemap
          }
        }
        if (childUrls.length > 0) {
          return {
            websiteUrl,
            sitemapUrl: smUrl,
            discoveredUrls: childUrls,
            note: `Đã đọc ${childUrls.length} URL từ sitemap index (${smUrl}).`,
          };
        }
      } else if (parsed.urls.length > 0) {
        return {
          websiteUrl,
          sitemapUrl: smUrl,
          discoveredUrls: parsed.urls.slice(0, maxUrls),
          note: `Đã đọc ${parsed.urls.length} URL từ ${smUrl}.`,
        };
      }
    } catch {
      // try next sitemap candidate
    }
  }

  // Fallback: fetch homepage HTML and extract internal links
  try {
    const homeRes = await safeHttpsRequest(websiteUrl, {
      method: "GET",
      headers: { "User-Agent": "AIMarketingOS-SitemapBot/2.0" },
      timeoutMs: 10_000,
      maxResponseBytes: 256 * 1024,
    });
    if (homeRes.ok) {
      const links = extractInternalLinksFromHtml(homeRes.text, websiteUrl, maxUrls);
      return {
        websiteUrl,
        sitemapUrl: null,
        discoveredUrls: links,
        note: `Không thấy sitemap.xml; đã trích xuất ${links.length} đường dẫn nội bộ từ trang chủ.`,
      };
    }
  } catch {
    // ignore fallback failure
  }

  return {
    websiteUrl,
    sitemapUrl: null,
    discoveredUrls: [websiteUrl],
    note: "Chỉ quét được trang chủ do website không mở sitemap.xml.",
  };
}

/**
 * Crawls up to `maxPagesToScan` representative pages from the website's sitemap
 * in bounded concurrency (3 at a time) and compiles a structured Knowledge Document.
 */
export async function crawlWebsiteSitemapToDigest(params: {
  websiteUrl: string;
  brandName: string;
  maxUrlsToDiscover?: number;
  maxPagesToScan?: number;
}): Promise<SitemapCrawlSummary> {
  const discovery = await discoverWebsiteSitemapUrls(
    params.websiteUrl,
    params.maxUrlsToDiscover ?? 30,
  );
  const maxPages = Math.min(8, Math.max(1, params.maxPagesToScan ?? 5));
  const pagesToScan = discovery.discoveredUrls.slice(0, maxPages);

  const scannedPages: ScannedUrlResult[] = [];
  const batchSize = 3;
  for (let i = 0; i < pagesToScan.length; i += batchSize) {
    const batch = pagesToScan.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((u) => scanPublicChannelUrl("website", u).catch(() => null)),
    );
    for (const r of results) {
      if (r && r.status === "ok") {
        scannedPages.push(r);
      }
    }
  }

  let hostname = "website";
  try {
    hostname = new URL(params.websiteUrl).hostname.toLowerCase();
  } catch {
    // keep default
  }

  const inventoryLines = discovery.discoveredUrls
    .slice(0, 30)
    .map((u, idx) => `${idx + 1}. ${u}`);

  const pageSummaries = scannedPages.map(
    (p) =>
      `## ${p.title || p.finalUrl}\n- URL: ${p.finalUrl}\n${p.description ? `- Mô tả: ${p.description}\n` : ""}${p.headings.length > 0 ? `- Mục chính: ${p.headings.slice(0, 6).join(" | ")}\n` : ""}- Tóm tắt nội dung: ${p.excerpt.slice(0, 480)}`,
  );

  const documentContent = [
    `# Bản đồ nội dung toàn Website: ${params.brandName} (${hostname})`,
    `> Nguồn: ${discovery.note} (Đã quét chi tiết ${scannedPages.length}/${discovery.discoveredUrls.length} trang).`,
    "",
    "## Danh mục URL hiện có trên Website (dùng cho Internal Link & tránh viết trùng)",
    inventoryLines.join("\n"),
    "",
    "## Tóm tắt chi tiết các trang quan trọng",
    pageSummaries.join("\n\n"),
  ]
    .join("\n")
    .slice(0, 35_000);

  return {
    websiteUrl: params.websiteUrl,
    discoveredUrls: discovery.discoveredUrls,
    scannedPages,
    documentTitle: `[Website Sitemap] ${params.brandName} (${hostname})`,
    documentContent,
    sourceKey: `website-sitemap:${hostname}`,
  };
}
