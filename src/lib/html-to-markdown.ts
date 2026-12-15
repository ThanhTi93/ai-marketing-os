/**
 * Converts AI-generated semantic HTML (<h2>, <h3>, <p>, <table>, <ul>, <li>,
 * <blockquote>, <a>, <strong>) into clean Markdown compatible with custom
 * Next.js/React Markdown blog renderers (like daykemit.edu.vn).
 *
 * WordPress (/wp-json/) endpoints should keep raw HTML; custom CMS endpoints
 * that render Markdown via paragraph/heading/table parsers receive clean Markdown.
 */

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'");
}

function stripInlineTags(input: string): string {
  return decodeHtmlEntities(
    input
      // Convert <a href="url">label</a> -> "label (url)" or "label" if url already in label
      .replace(
        /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
        (_m, href: string, text: string) => {
          const cleanText = text.replace(/<[^>]+>/g, "").trim();
          const cleanHref = href.trim();
          if (!cleanText) return cleanHref;
          if (!cleanHref || cleanText.includes(cleanHref)) return cleanText;
          return `${cleanText} (${cleanHref})`;
        },
      )
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(?:strong|b|em|i|u|span|code|mark|small)[^>]*>/gi, "")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .trim();
}

function convertTableToMarkdown(tableHtml: string): string {
  const rowMatches = tableHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi);
  if (!rowMatches || rowMatches.length === 0) {
    return stripInlineTags(tableHtml);
  }

  const rows: string[][] = [];
  for (const rowHtml of rowMatches) {
    const cellMatches = rowHtml.match(/<(?:th|td)\b[^>]*>[\s\S]*?<\/(?:th|td)>/gi);
    if (!cellMatches || cellMatches.length === 0) continue;
    const cells = cellMatches.map((cell) =>
      stripInlineTags(cell).replace(/\|/g, "/").replace(/\n+/g, " "),
    );
    rows.push(cells);
  }

  if (rows.length === 0) return "";
  const colCount = Math.max(...rows.map((r) => r.length));
  const normalizeRow = (r: string[]) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push("");
    return `| ${padded.join(" | ")} |`;
  };

  const header = normalizeRow(rows[0]!);
  const divider = `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`;
  const body = rows.slice(1).map(normalizeRow);

  return `\n\n${[header, divider, ...body].join("\n")}\n\n`;
}

export function looksLikeHtml(content: string): boolean {
  return /<(?:h[1-6]|p|table|thead|tbody|tr|th|td|ul|ol|li|blockquote|div|section|article|strong)\b/i.test(
    content,
  );
}

export function isWordPressEndpoint(endpointUrl: string | null | undefined): boolean {
  if (!endpointUrl) return false;
  return /\/wp-json\//i.test(endpointUrl);
}

export function htmlToCleanMarkdown(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || !looksLikeHtml(trimmed)) {
    return trimmed;
  }

  let md = trimmed
    // Remove duplicate <h1> blocks (blog templates render post.title as <h1>)
    .replace(/<h1\b[^>]*>[\s\S]*?<\/h1>\s*/gi, "")
    // Convert HTML tables first before stripping inner tags
    .replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (m) =>
      convertTableToMarkdown(m),
    )
    // Headings
    .replace(
      /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi,
      (_m, inner: string) => `\n\n## ${stripInlineTags(inner)}\n\n`,
    )
    .replace(
      /<h3\b[^>]*>([\s\S]*?)<\/h3>/gi,
      (_m, inner: string) => `\n\n### ${stripInlineTags(inner)}\n\n`,
    )
    .replace(
      /<h[4-6]\b[^>]*>([\s\S]*?)<\/h[4-6]>/gi,
      (_m, inner: string) => `\n\n### ${stripInlineTags(inner)}\n\n`,
    )
    // Blockquotes
    .replace(
      /<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi,
      (_m, inner: string) => {
        const text = stripInlineTags(inner).replace(/\n+/g, " ");
        return text ? `\n\n> ${text}\n\n` : "";
      },
    )
    // Lists
    .replace(/<(?:ul|ol)\b[^>]*>([\s\S]*?)<\/(?:ul|ol)>/gi, (_m, inner: string) => {
      const items = inner.match(/<li\b[^>]*>[\s\S]*?<\/li>/gi) ?? [];
      if (items.length === 0) return `\n\n${stripInlineTags(inner)}\n\n`;
      const lines = items
        .map((li) => `- ${stripInlineTags(li).replace(/\n+/g, " ")}`)
        .filter((line) => line.length > 2);
      return `\n\n${lines.join("\n")}\n\n`;
    })
    // Paragraphs & generic block containers
    .replace(
      /<p\b[^>]*>([\s\S]*?)<\/p>/gi,
      (_m, inner: string) => {
        const text = stripInlineTags(inner);
        return text ? `\n\n${text}\n\n` : "";
      },
    )
    .replace(/<\/?(?:div|section|article|header|footer|main|aside)[^>]*>/gi, "\n\n");

  // Clean any leftover inline tags
  md = decodeHtmlEntities(
    md
      .replace(
        /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
        (_m, href: string, text: string) => {
          const cleanText = text.replace(/<[^>]+>/g, "").trim();
          const cleanHref = href.trim();
          if (!cleanText) return cleanHref;
          if (!cleanHref || cleanText.includes(cleanHref)) return cleanText;
          return `${cleanText} (${cleanHref})`;
        },
      )
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  );

  // Normalize blank lines (keep double newlines between blocks so split('\n\n') parsers work cleanly)
  return md
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
