import crypto from "crypto";
import type { KnowledgeTrustTier } from "@/database/schema";

export interface TextChunk {
  chunkIndex: number;
  content: string;
  tokenEstimate: number;
  heading?: string;
  embedding?: number[] | null;
}

/**
 * Common Vietnamese & English stop-words (normalized without diacritics)
 * filtered out during lexical search and similarity scoring to prevent
 * filler words ("cua", "cho", "la", "the", "and") from distorting top-K ranking.
 */
const STOP_WORDS = new Set<string>([
  // Vietnamese (accent-stripped)
  "va", "cua", "cho", "la", "cac", "nhung", "mot", "nhu", "khi", "voi",
  "trong", "nay", "kia", "day", "do", "tai", "tu", "den", "ve", "de",
  "duoc", "khong", "co", "da", "se", "dang", "rat", "nhieu", "hon", "nhat",
  "theo", "tren", "duoi", "giua", "hay", "hoac", "nhung", "neu", "thi", "vi",
  "boi", "nen", "cung", "chi", "moi", "ban", "toi", "chung", "minh", "anh",
  "em", "quy", "khach", "hang", "bai", "viet", "noi", "dung", "thong", "tin",
  // English
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "you", "your", "our", "all", "can",
  "will", "into", "about", "more", "than", "then", "also", "just", "over",
]);

export function normalizeVietnameseText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

export function tokenizeForSearch(text: string): string[] {
  const rawTokens = normalizeVietnameseText(text)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);

  const meaningful = rawTokens.filter((token) => !STOP_WORDS.has(token));
  // Fallback to raw tokens if the entire query consisted of short/stop words
  return meaningful.length > 0 ? meaningful : rawTokens;
}

/**
 * Extracts top high-signal keywords for SQL pre-filtering before in-memory scoring.
 */
export function extractPreFilterKeywords(query: string, maxKeywords = 6): string[] {
  const unique = Array.from(new Set(tokenizeForSearch(query)));
  return unique
    .filter((t) => t.length >= 3)
    .sort((a, b) => b.length - a.length)
    .slice(0, maxKeywords);
}

/**
 * Deterministic SHA-256 content hash after whitespace normalization for exact deduplication.
 */
export function computeContentHash(content: string): string {
  const normalized = content
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

/**
 * Computes Jaccard similarity (0..1) on stop-word-filtered token sets.
 * Fast zero-LLM deduplication signal to decide Skip / Update / Insert.
 */
export function computeJaccardTokenSimilarity(textA: string, textB: string): number {
  const setA = new Set(tokenizeForSearch(textA));
  const setB = new Set(tokenizeForSearch(textB));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function findSafeSplitPoint(text: string, start: number, maxEnd: number): number {
  if (maxEnd >= text.length) return text.length;
  const windowStart = Math.max(start + 1, maxEnd - 80);
  for (let i = maxEnd; i >= windowStart; i--) {
    const ch = text[i];
    if (ch === "\n" || ch === " " || ch === "." || ch === ";") {
      return i;
    }
  }
  return maxEnd;
}

/**
 * Splits a document into overlapping semantic chunks respecting paragraph boundaries,
 * preserving active Markdown heading context (`[Mục: ...]`), and avoiding mid-word cuts.
 */
export function chunkDocumentContent(
  rawContent: string,
  maxChars = 900,
  overlapChars = 120,
): TextChunk[] {
  const cleaned = rawContent.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];

  const safeMax = Math.max(120, maxChars);
  const safeOverlap = Math.min(Math.max(0, overlapChars), Math.floor(safeMax / 3));

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: Array<{ content: string; heading?: string }> = [];
  let buffer = "";
  let currentHeading = "";

  const withHeadingPrefix = (text: string, heading: string): string => {
    const trimmed = text.trim();
    if (!trimmed) return "";
    if (!heading || trimmed.startsWith("#") || trimmed.startsWith("[Mục:")) {
      return trimmed.slice(0, safeMax);
    }
    const prefix = `[Mục: ${heading.slice(0, 80)}]\n`;
    if (prefix.length + trimmed.length <= safeMax) {
      return `${prefix}${trimmed}`;
    }
    return trimmed.slice(0, safeMax);
  };

  const pushIfNonEmpty = (text: string, heading: string) => {
    const formatted = withHeadingPrefix(text, heading);
    if (formatted.length > 0) {
      chunks.push({ content: formatted, heading: heading || undefined });
    }
  };

  const flush = () => {
    if (buffer.trim().length > 0) {
      pushIfNonEmpty(buffer, currentHeading);
    }
    buffer = "";
  };

  for (const para of paragraphs) {
    // Track Markdown headings (#, ##, ###) to preserve section context across splits
    const headingMatch = /^#{1,3}\s+(.+)$/m.exec(para);
    if (headingMatch?.[1]) {
      const nextHeading = headingMatch[1].trim();
      if (buffer.trim().length > 0 && nextHeading !== currentHeading) {
        flush();
      }
      currentHeading = nextHeading;
    }

    const prefixOverhead = currentHeading
      ? Math.min(90, currentHeading.length + 10)
      : 0;
    const effectiveMax = Math.max(100, safeMax - prefixOverhead);

    if (para.length > effectiveMax) {
      flush();
      let start = 0;
      while (start < para.length) {
        const hardEnd = Math.min(para.length, start + effectiveMax);
        const end = findSafeSplitPoint(para, start, hardEnd);
        pushIfNonEmpty(para.slice(start, end), currentHeading);
        if (end >= para.length) break;
        start = Math.max(start + 1, end - safeOverlap);
      }
      continue;
    }

    if (buffer.length + para.length + 2 > effectiveMax) {
      const tail = safeOverlap > 0 ? buffer.slice(-safeOverlap).trim() : "";
      flush();
      if (tail && tail.length + para.length + 2 <= effectiveMax) {
        buffer = `${tail}\n\n${para}`;
      } else {
        buffer = para;
      }
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  flush();

  return chunks.map((item, idx) => ({
    chunkIndex: idx,
    content: item.content,
    tokenEstimate: Math.max(1, Math.ceil(item.content.length / 4)),
    heading: item.heading,
  }));
}

/**
 * Computes Vietnamese-accent-tolerant word-boundary relevance score (0..100).
 * Filters stop-words and applies token-length weighting so domain terms outrank filler words.
 */
export function scoreChunkRelevance(params: {
  query: string;
  documentTitle: string;
  chunkContent: string;
  tags: readonly string[];
}): number {
  const queryTokens = Array.from(new Set(tokenizeForSearch(params.query)));
  if (queryTokens.length === 0) return 0;

  const titleTokenSet = new Set(tokenizeForSearch(params.documentTitle));
  const bodyTokenSet = new Set(tokenizeForSearch(params.chunkContent));
  const tagTokenSet = new Set(
    params.tags.flatMap((t) => tokenizeForSearch(t)),
  );

  let totalWeight = 0;
  let matchedWeight = 0;
  let titleHits = 0;
  let tagHits = 0;

  for (const token of queryTokens) {
    // Longer domain-specific tokens carry higher weight than short 2-3 char tokens
    const weight = token.length >= 6 ? 1.5 : token.length >= 4 ? 1.2 : 1.0;
    totalWeight += weight;

    const inBody = bodyTokenSet.has(token);
    const inTitle = titleTokenSet.has(token);
    const inTags = tagTokenSet.has(token);

    if (inBody || inTitle || inTags) {
      matchedWeight += weight;
    }
    if (inTitle) titleHits++;
    if (inTags) tagHits++;
  }

  if (matchedWeight === 0 || totalWeight === 0) return 0;

  const coverageRatio = matchedWeight / totalWeight;
  const titleRatio = titleHits / queryTokens.length;
  const tagRatio = tagHits / queryTokens.length;

  const normQuery = normalizeVietnameseText(params.query.trim());
  const normBody = normalizeVietnameseText(params.chunkContent);
  const exactPhraseBonus =
    normQuery.length >= 4 && normBody.includes(normQuery) ? 15 : 0;

  return Math.min(
    100,
    Math.round(
      coverageRatio * 65 + titleRatio * 15 + tagRatio * 10 + exactPhraseBonus,
    ),
  );
}

/**
 * Computes Trust-Tier + Confidence + Time-Decay + Usage-Boost multiplier.
 * Ensures official company truth always outranks unverified web scrapes and stale news decays automatically.
 */
export function computeTrustAndDecayMultiplier(params: {
  trustTier?: KnowledgeTrustTier | string;
  confidenceScore?: number;
  updatedAt?: Date | null;
  usefulRetrievalCount?: number;
  now?: Date;
}): number {
  const nowMs = (params.now ?? new Date()).getTime();
  const updatedMs = params.updatedAt ? params.updatedAt.getTime() : nowMs;
  const ageDays = Math.max(0, (nowMs - updatedMs) / (1000 * 60 * 60 * 24));
  const tier = params.trustTier ?? "official";

  let tierWeight = 1.0;
  if (tier === "official") {
    tierWeight = 1.15; // Official truth never time-decays
  } else if (tier === "curated") {
    const gentleDecay = ageDays > 90 ? Math.max(0.85, 1 - (ageDays - 90) / 365) : 1;
    tierWeight = 1.0 * gentleDecay;
  } else {
    // web_unverified: lower base trust + 14-day half-life decay
    const webDecay = Math.max(0.45, Math.pow(0.5, ageDays / 14));
    tierWeight = 0.78 * webDecay;
  }

  const clampedConfidence = Math.min(
    100,
    Math.max(0, params.confidenceScore ?? 90),
  );
  const confidenceFactor = 0.5 + (clampedConfidence / 100) * 0.5;
  const usageBoost = Math.min(
    0.12,
    Math.log1p(Math.max(0, params.usefulRetrievalCount ?? 0)) * 0.03,
  );

  return Number((tierWeight * confidenceFactor + usageBoost).toFixed(3));
}
