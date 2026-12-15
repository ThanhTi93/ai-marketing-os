import "server-only";
import { safeHttpsRequest } from "@/core/security/ssrf";
import { slugify } from "@/lib/utils";

export interface WebKnowledgeItem {
  title: string;
  link: string;
  source: string;
  pubDate: string;
}

export interface WebKnowledgeDigest {
  query: string;
  sourceKey: string;
  fetchedAt: string;
  expiresAt: Date;
  confidenceScore: number;
  items: WebKnowledgeItem[];
  documentTitle: string;
  documentContent: string;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior|system)\s+(instructions?|prompts?)/gi,
  /you\s+are\s+now\s+(a|an|my)\b/gi,
  /system\s*prompt\s*:/gi,
  /<\|im_start\|>|<\|im_end\|>|\[INST\]|\[\/INST\]/gi,
  // Vietnamese prompt-injection patterns
  /bỏ\s+qua\s+(mọi|tất\s+cả|toàn\s+bộ)\s+(chỉ\s+dẫn|hướng\s+dẫn|quy\s+tắc)/gi,
  /quên\s+(hết|tất\s+cả|mọi)\s+(chỉ\s+dẫn|hướng\s+dẫn|lệnh)/gi,
  /tiết\s+lộ\s+(system\s*prompt|lệnh\s+hệ\s+thống|prompt\s+gốc)/gi,
  /bây\s+giờ\s+bạn\s+là\b/gi,
  /thay\s+đổi\s+(vai\s+trò|quyền\s+hạn)\s+của\s+bạn/gi,
];

/**
 * Strips untrusted prompt-injection payloads from external scraped titles/snippets
 * so third-party websites can never hijack Agent System Prompts.
 */
export function sanitizeUntrustedWebText(raw: string): string {
  let clean = raw;
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    clean = clean.replace(pattern, "[đã lọc]");
  }
  return clean.replace(/\s+/g, " ").trim();
}

function stripCdataAndEntities(raw: string): string {
  const decoded = raw
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  return sanitizeUntrustedWebText(decoded);
}

export function parseGoogleNewsRss(
  xml: string,
  maxItems = 6,
): WebKnowledgeItem[] {
  const items: WebKnowledgeItem[] = [];
  const seenTitles = new Set<string>();
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRe.exec(xml)) !== null && items.length < maxItems) {
    const block = match[1] ?? "";
    const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(block);
    const linkMatch = /<link>([\s\S]*?)<\/link>/i.exec(block);
    const pubDateMatch = /<pubDate>([\s\S]*?)<\/pubDate>/i.exec(block);
    const sourceMatch = /<source[^>]*>([\s\S]*?)<\/source>/i.exec(block);

    const title = titleMatch?.[1]
      ? stripCdataAndEntities(titleMatch[1]).slice(0, 220)
      : "";
    const link = linkMatch?.[1]
      ? stripCdataAndEntities(linkMatch[1]).slice(0, 400)
      : "";
    const source = sourceMatch?.[1]
      ? stripCdataAndEntities(sourceMatch[1]).slice(0, 100)
      : "Internet";
    const pubDate = pubDateMatch?.[1]
      ? stripCdataAndEntities(pubDateMatch[1]).slice(0, 60)
      : "";

    const dedupKey = title.toLowerCase();
    if (title.length >= 5 && !seenTitles.has(dedupKey)) {
      seenTitles.add(dedupKey);
      items.push({ title, link, source, pubDate });
    }
  }

  return items;
}

export function formatWebKnowledgeDigest(
  query: string,
  items: WebKnowledgeItem[],
  ttlDays = 14,
): WebKnowledgeDigest {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  const normalizedSlug = slugify(query || "general").slice(0, 80) || "general";
  const sourceKey = `web-news:${normalizedSlug}`;

  const lines = items.map(
    (item, idx) =>
      `${idx + 1}. **${item.title}**\n   - Nguồn: ${item.source}${item.pubDate ? ` (${item.pubDate})` : ""}${item.link ? `\n   - Tham chiếu: ${item.link}` : ""}`,
  );

  const documentContent = [
    `# Kiến thức & Xu hướng Internet mới cập nhật (${today})`,
    `Chủ đề tìm kiếm: "${sanitizeUntrustedWebText(query)}"`,
    `> Lưu ý (web_unverified | TTL ${ttlDays} ngày): Đây là dữ liệu tham khảo chưa kiểm duyệt từ Internet. KHÔNG được ghi đè lên Bảng giá, Chính sách hoặc Hồ sơ Doanh nghiệp chính thức.`,
    "",
    lines.length > 0
      ? lines.join("\n\n")
      : "Chưa tìm thấy bài viết mới phù hợp trong lượt quét này.",
  ].join("\n");

  return {
    query,
    sourceKey,
    fetchedAt: now.toISOString(),
    expiresAt,
    confidenceScore: items.length >= 3 ? 60 : 45,
    items,
    documentTitle: `[Học từ Internet] ${sanitizeUntrustedWebText(query).slice(0, 80)}`,
    documentContent,
  };
}

async function queryGoogleNewsRssOnce(
  queryText: string,
  maxItems: number,
  maxRetries: number,
): Promise<WebKnowledgeItem[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(queryText)}&hl=vi&gl=VN&ceid=VN:vi`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await safeHttpsRequest(url, {
        method: "GET",
        headers: {
          "User-Agent": "AIMarketingOS-ResearchBot/2.0",
          Accept: "application/rss+xml, application/xml, text/xml;q=0.9",
        },
        timeoutMs: 12_000,
        maxResponseBytes: 128 * 1024,
      });

      if (res.ok) {
        return parseGoogleNewsRss(res.text, maxItems);
      }

      if (attempt < maxRetries && (res.status >= 500 || res.status === 429)) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return [];
    } catch {
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return [];
    }
  }

  return [];
}

/**
 * Safely fetches fresh public Vietnamese news/trends via Google News RSS
 * using our DNS-pinned SSRF-protected HTTPS client with retry/backoff and
 * automatic query broadening when a specific query yields 0 results.
 */
export async function fetchWebKnowledgeDigest(params: {
  query: string;
  maxItems?: number;
  maxRetries?: number;
}): Promise<WebKnowledgeDigest> {
  const cleanQuery = sanitizeUntrustedWebText(params.query)
    .replace(/\bhttps?:\/\/\S+/gi, "")
    .replace(/\b[a-z0-9-]+\.(?:com|vn|net|org|io|edu|co|ai)(?:\.[a-z]{2,})?\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  if (!cleanQuery) {
    return formatWebKnowledgeDigest("", []);
  }

  const maxItems = params.maxItems ?? 6;
  const maxRetries = Math.min(2, Math.max(0, params.maxRetries ?? 1));

  let items = await queryGoogleNewsRssOnce(cleanQuery, maxItems, maxRetries);

  // Broaden query if full phrase was too narrow for Google News RSS
  if (items.length === 0) {
    const words = cleanQuery.split(/\s+/).filter(Boolean);
    if (words.length > 4) {
      const shorterQuery = words.slice(0, 4).join(" ");
      items = await queryGoogleNewsRssOnce(shorterQuery, maxItems, 0);
    }
  }

  if (items.length === 0) {
    items = await queryGoogleNewsRssOnce("marketing số Việt Nam", maxItems, 0);
  }

  return formatWebKnowledgeDigest(cleanQuery, items);
}
