export interface TextChunk {
  chunkIndex: number;
  content: string;
  tokenEstimate: number;
}

export function normalizeVietnameseText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

export function tokenizeForSearch(text: string): string[] {
  return normalizeVietnameseText(text)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);
}

/**
 * Splits a document into overlapping semantic chunks respecting paragraph boundaries
 * and strictly honoring `maxChars` without overflow.
 */
export function chunkDocumentContent(
  rawContent: string,
  maxChars = 900,
  overlapChars = 120,
): TextChunk[] {
  const cleaned = rawContent.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];

  const safeMax = Math.max(100, maxChars);
  const safeOverlap = Math.min(Math.max(0, overlapChars), Math.floor(safeMax / 3));

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = "";

  const pushIfNonEmpty = (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length > 0) {
      chunks.push(trimmed);
    }
  };

  const flush = () => {
    pushIfNonEmpty(buffer);
    buffer = "";
  };

  for (const para of paragraphs) {
    if (para.length > safeMax) {
      flush();
      let start = 0;
      while (start < para.length) {
        const end = Math.min(para.length, start + safeMax);
        pushIfNonEmpty(para.slice(start, end));
        if (end >= para.length) break;
        start = Math.max(start + 1, end - safeOverlap);
      }
      continue;
    }

    if (buffer.length + para.length + 2 > safeMax) {
      const tail = safeOverlap > 0 ? buffer.slice(-safeOverlap).trim() : "";
      flush();
      if (tail && tail.length + para.length + 2 <= safeMax) {
        buffer = `${tail}\n\n${para}`;
      } else {
        buffer = para;
      }
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  flush();

  return chunks.map((content, idx) => ({
    chunkIndex: idx,
    content,
    tokenEstimate: Math.max(1, Math.ceil(content.length / 4)),
  }));
}

/**
 * Computes Vietnamese-accent-tolerant word-boundary relevance score (0..100).
 * Uses whole-token Set matching to avoid 2-char substring false positives.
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

  let matchedCount = 0;
  let titleHits = 0;
  let tagHits = 0;

  for (const token of queryTokens) {
    const inBody = bodyTokenSet.has(token);
    const inTitle = titleTokenSet.has(token);
    const inTags = tagTokenSet.has(token);

    if (inBody || inTitle || inTags) {
      matchedCount++;
    }
    if (inTitle) titleHits++;
    if (inTags) tagHits++;
  }

  if (matchedCount === 0) return 0;

  const coverageRatio = matchedCount / queryTokens.length;
  const titleRatio = titleHits / queryTokens.length;
  const tagRatio = tagHits / queryTokens.length;

  const normQuery = normalizeVietnameseText(params.query.trim());
  const normBody = normalizeVietnameseText(params.chunkContent);
  const exactPhraseBonus =
    normQuery.length >= 4 && normBody.includes(normQuery) ? 15 : 0;

  return Math.min(
    100,
    Math.round(coverageRatio * 65 + titleRatio * 15 + tagRatio * 10 + exactPhraseBonus),
  );
}
