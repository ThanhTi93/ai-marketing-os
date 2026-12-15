import { normalizeVietnameseText } from "./chunker";
import { sanitizeUntrustedWebText } from "./web-learning";

export interface NormalizedErpProperty {
  code: string;
  title: string;
  priceText: string;
  priceVnd: number | null;
  areaText: string;
  locationText: string;
  specsText: string;
  description: string;
  imageUrls: string[];
}

function firstNonEmptyString(
  obj: Record<string, unknown>,
  keys: readonly string[],
): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      return sanitizeUntrustedWebText(val.trim());
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const nested = val as Record<string, unknown>;
      const nestedName =
        typeof nested.name === "string"
          ? nested.name
          : typeof nested.title === "string"
            ? nested.title
            : typeof nested.label === "string"
              ? nested.label
              : "";
      if (nestedName.trim()) {
        return sanitizeUntrustedWebText(nestedName.trim());
      }
    }
  }
  return "";
}

function formatPriceValue(raw: unknown): string {
  if (typeof raw === "string" && raw.trim()) {
    return sanitizeUntrustedWebText(raw.trim());
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    if (raw >= 1_000_000_000) {
      const ty = (raw / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "");
      return `${ty} tỷ VNĐ`;
    }
    if (raw >= 1_000_000) {
      const tr = (raw / 1_000_000).toFixed(1).replace(/\.0$/, "");
      return `${tr} triệu VNĐ`;
    }
    return `${raw.toLocaleString("vi-VN")} VNĐ`;
  }
  return "";
}

function extractSingleUrlFromCandidate(candidate: unknown): string | null {
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return null;
  }
  if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
    const rec = candidate as Record<string, unknown>;
    const nested =
      rec.publicUrl ??
      rec.cdnUrl ??
      rec.url ??
      rec.src ??
      rec.path ??
      rec.imageUrl ??
      rec.fileUrl ??
      rec.filePath ??
      rec.imagePath ??
      rec.fullUrl ??
      rec.originalUrl ??
      rec.link ??
      rec.image;
    if (typeof nested === "string" && /^https?:\/\//i.test(nested.trim())) {
      return nested.trim();
    }
  }
  return null;
}

function collectUrlsFromValue(val: unknown): string[] {
  const urls: string[] = [];
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return collectUrlsFromValue(parsed);
        }
      } catch {
        // fallback to comma-split below
      }
    }
    for (const part of trimmed.split(/[\n,]+/)) {
      const u = part.trim();
      if (/^https?:\/\//i.test(u)) urls.push(u);
    }
    return urls;
  }

  if (Array.isArray(val)) {
    const publicOnly: string[] = [];
    const fallbackAll: string[] = [];
    for (const item of val) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        const pubFlag =
          rec.isPublic ?? rec.public ?? rec.publicFlg ?? rec.is_public;
        const privFlag = rec.isPrivate ?? rec.private ?? rec.is_private;
        const u = extractSingleUrlFromCandidate(item);
        if (!u) continue;
        if (pubFlag === true || pubFlag === 1 || pubFlag === "1" || pubFlag === "true") {
          publicOnly.push(u);
        } else if (
          pubFlag === false ||
          pubFlag === 0 ||
          privFlag === true ||
          privFlag === 1
        ) {
          // explicitly non-public: only use if no public items exist
          continue;
        } else {
          fallbackAll.push(u);
        }
      } else {
        const u = extractSingleUrlFromCandidate(item);
        if (u) fallbackAll.push(u);
      }
    }
    return publicOnly.length > 0 ? publicOnly : fallbackAll;
  }

  const single = extractSingleUrlFromCandidate(val);
  if (single) urls.push(single);
  return urls;
}

function extractImageUrls(obj: Record<string, unknown>): string[] {
  const publicKeys = [
    "publicImages",
    "publicImageUrls",
    "publicPhotos",
    "imagesPublic",
    "imagePublic",
    "anhPublic",
    "publicMedia",
    "publicFiles",
    "publicGallery",
    "listImagePublic",
    "publicImageList",
  ];

  // 1. Prioritize explicit public image keys (plus any dynamic *public*image* key)
  const dynamicPublicKeys = Object.keys(obj).filter(
    (k) =>
      /public/i.test(k) &&
      /(?:img|image|photo|media|file|gallery|anh|pic|url)/i.test(k),
  );
  const publicUrls: string[] = [];
  for (const key of Array.from(new Set([...publicKeys, ...dynamicPublicKeys]))) {
    if (obj[key] !== undefined && obj[key] !== null) {
      publicUrls.push(...collectUrlsFromValue(obj[key]));
    }
  }
  if (publicUrls.length > 0) {
    return Array.from(new Set(publicUrls)).slice(0, 10);
  }

  // 2. Fallback to standard image list keys
  const urls: string[] = [];
  for (const key of [
    "images",
    "imageUrls",
    "photoUrls",
    "photos",
    "hinhAnh",
    "media",
    "mediaFiles",
    "gallery",
    "realEstateImages",
    "imageList",
    "picture",
    "pictures",
    "attachments",
    "files",
    "file",
    "imgs",
    "img",
    "image",
    "thumbnail",
    "avatar",
  ]) {
    const val = obj[key];
    if (val !== undefined && val !== null) {
      urls.push(...collectUrlsFromValue(val));
    }
  }
  return Array.from(new Set(urls)).slice(0, 10);
}

/**
 * Extracts an array of product/real-estate records from arbitrary ERP JSON shapes:
 * `[...]`, `{ data: [...] }`, `{ data: { items/rows/list: [...] } }`, `{ results: [...] }`, etc.
 */
export function extractErpRecordsFromJson(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.filter(
      (x): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x),
    );
  }
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, unknown>;

  for (const key of [
    "data",
    "items",
    "results",
    "rows",
    "list",
    "records",
    "realEstate",
    "products",
  ]) {
    const candidate = root[key];
    if (Array.isArray(candidate)) {
      return candidate.filter(
        (x): x is Record<string, unknown> =>
          Boolean(x) && typeof x === "object" && !Array.isArray(x),
      );
    }
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      const nested = extractErpRecordsFromJson(candidate);
      if (nested.length > 0) return nested;
    }
  }

  return [root];
}

export function normalizeErpPropertyRecord(
  record: Record<string, unknown>,
  index: number,
): NormalizedErpProperty {
  const code =
    firstNonEmptyString(record, [
      "code",
      "maCan",
      "maBds",
      "propertyCode",
      "sku",
      "id",
      "_id",
    ]) || `SP-${index + 1}`;

  const street = firstNonEmptyString(record, ["street", "duong", "address", "diaChi", "fullAddress"]);
  const ward = firstNonEmptyString(record, ["ward", "phuong", "wardName"]);
  const district = firstNonEmptyString(record, ["district", "quan", "districtName"]);
  const province = firstNonEmptyString(record, ["province", "city", "tinh", "thanhPho"]);
  const locationParts = Array.from(
    new Set([street, ward, district, province].filter(Boolean)),
  );
  const locationText = locationParts.join(", ");

  const title =
    firstNonEmptyString(record, [
      "title",
      "name",
      "ten",
      "tieuDe",
      "subject",
      "projectName",
      "tenDuAn",
    ]) ||
    (locationText ? `Bất động sản ${locationText}` : `Sản phẩm ${code}`);

  const rawPrice =
    record.price ??
    record.giaBan ??
    record.gia ??
    record.totalPrice ??
    record.amount;
  const priceVnd =
    typeof rawPrice === "number" && Number.isFinite(rawPrice) && rawPrice > 0
      ? Math.round(rawPrice)
      : null;

  const priceText =
    formatPriceValue(
      record.priceText ??
        record.giaBanText ??
        rawPrice,
    ) || "Liên hệ";

  const areaRaw = firstNonEmptyString(record, [
    "area",
    "dienTich",
    "landArea",
    "usableArea",
    "acreage",
    "dt",
  ]);
  const areaText = areaRaw
    ? /[a-zA-Z²]/.test(areaRaw)
      ? areaRaw
      : `${areaRaw} m²`
    : "";

  const legal = firstNonEmptyString(record, ["legal", "phapLy", "soHong"]);
  const direction = firstNonEmptyString(record, ["direction", "huong"]);
  const floors = firstNonEmptyString(record, ["floors", "soTang", "tang"]);
  const bedrooms = firstNonEmptyString(record, ["bedrooms", "phongNgu", "pn"]);
  const width = firstNonEmptyString(record, ["width", "chieuNgang", "matTien"]);
  const length = firstNonEmptyString(record, ["length", "chieuDai"]);
  const dimensionText =
    width && length ? `${width}m x ${length}m` : width ? `Ngang ${width}m` : "";

  const specsText = [
    dimensionText ? `Kích thước: ${dimensionText}` : "",
    floors ? `Kết cấu: ${floors} tầng` : "",
    bedrooms ? `Phòng ngủ: ${bedrooms}` : "",
    direction ? `Hướng: ${direction}` : "",
    legal ? `Pháp lý: ${legal}` : "",
  ]
    .filter(Boolean)
    .join(" | ");

  const description = firstNonEmptyString(record, [
    "description",
    "moTa",
    "detail",
    "chiTiet",
    "note",
    "ghiChu",
    "content",
  ]).slice(0, 1200);

  return {
    code,
    title: title.slice(0, 180),
    priceText,
    priceVnd,
    areaText,
    locationText: locationText.slice(0, 260),
    specsText,
    description,
    imageUrls: extractImageUrls(record),
  };
}

export function formatErpPropertiesToDocuments(params: {
  records: NormalizedErpProperty[];
  sourceLabel?: string;
}): Array<{
  title: string;
  sourceKey: string;
  content: string;
  tags: string[];
}> {
  // Deduplicate by stable key (code, or title+location) keeping the latest entry
  const dedupedMap = new Map<string, NormalizedErpProperty>();
  for (const item of params.records) {
    const rawKey =
      item.code && !/^SP-\d+$/i.test(item.code)
        ? item.code
        : `${item.title}-${item.locationText}`;
    const stableSlug =
      rawKey
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80) || "item";
    dedupedMap.set(stableSlug, item);
  }

  const docs: Array<{
    title: string;
    sourceKey: string;
    content: string;
    tags: string[];
  }> = [];

  for (const [stableSlug, item] of dedupedMap.entries()) {
    const title = `[${item.code}] ${item.title}`;
    const content = [
      `## [${item.code}] ${item.title}`,
      params.sourceLabel ? `- Nguồn: ${params.sourceLabel}` : "",
      `- Giá bán: ${item.priceText}`,
      item.areaText ? `- Diện tích: ${item.areaText}` : "",
      item.locationText ? `- Vị trí / Địa chỉ: ${item.locationText}` : "",
      item.specsText ? `- Thông số: ${item.specsText}` : "",
      item.description ? `- Mô tả chi tiết: ${item.description}` : "",
      item.imageUrls.length > 0
        ? `- Ảnh sản phẩm: ${item.imageUrls.join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    docs.push({
      title: title.slice(0, 160),
      sourceKey: `erp-item:${stableSlug}`,
      content,
      tags: ["erp-import", "real-estate", "product-catalog"],
    });
  }

  return docs;
}

const COMMAND_STOPWORDS = new Set([
  "tao",
  "bai",
  "dang",
  "fb",
  "facebook",
  "tiktok",
  "website",
  "cho",
  "san",
  "pham",
  "co",
  "trong",
  "kho",
  "tri",
  "thuc",
  "lay",
  "luon",
  "anh",
  "hinh",
  "do",
  "nay",
  "viet",
  "giup",
  "toi",
  "nhe",
  "ve",
  "mot",
  "cac",
  "cua",
  "va",
  "len",
  "page",
  "fanpage",
  "gioi",
  "thieu",
]);

export interface ErpCandidateDoc {
  id: string;
  title: string;
  content: string;
  sourceKey?: string | null;
  tags?: string[];
}

export function extractCleanProductTitle(docTitle: string): string {
  return docTitle.replace(/^\[[^\]]+\]\s*/, "").trim();
}

export function extractProductImageUrlsFromContent(content: string): string[] {
  const found: string[] = [];
  const pushClean = (raw: string) => {
    const cleaned = raw.trim().replace(/[),.;]+$/, "");
    if (/^https?:\/\//i.test(cleaned) && !found.includes(cleaned)) {
      found.push(cleaned);
    }
  };

  // 1. Explicit "- Ảnh sản phẩm: ..." line(s)
  const lineRe = /-?\s*Ảnh sản phẩm\s*:\s*([^\n]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(content)) !== null) {
    if (m[1]) {
      for (const part of m[1].split(",")) {
        pushClean(part);
      }
    }
  }

  // 2. Markdown images ![alt](https://...)
  const mdRe = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi;
  while ((m = mdRe.exec(content)) !== null) {
    if (m[1]) pushClean(m[1]);
  }

  // 3. Direct image URLs anywhere in the document content
  const urlRe =
    /https?:\/\/[^\s<>"')\]]+\.(?:jpg|jpeg|png|webp|avif|gif)(?:\?[^\s<>"')\]]*)?/gi;
  while ((m = urlRe.exec(content)) !== null) {
    if (m[0]) pushClean(m[0]);
  }

  return found.slice(0, 6);
}

/**
 * Matches a user command against imported ERP product documents using
 * accent-insensitive Vietnamese normalization, exact title/code matching,
 * and distinctive token overlap (ignoring command boilerplate words).
 */
export function findTopMatchingErpProducts<T extends ErpCandidateDoc>(
  docs: readonly T[],
  commandText: string,
  limit = 5,
): Array<{ doc: T; cleanTitle: string; imageUrls: string[]; score: number }> {
  const normCmd = normalizeVietnameseText(commandText);
  const cmdTokens = normCmd
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !COMMAND_STOPWORDS.has(t));

  const matches: Array<{
    doc: T;
    cleanTitle: string;
    imageUrls: string[];
    score: number;
  }> = [];

  for (const doc of docs) {
    const isErp =
      Boolean(doc.sourceKey?.startsWith("erp-")) ||
      Boolean(doc.tags?.includes("erp-import"));

    const cleanTitle = extractCleanProductTitle(doc.title);
    const normTitle = normalizeVietnameseText(cleanTitle);
    const normCode = doc.sourceKey?.startsWith("erp-item:")
      ? doc.sourceKey.slice("erp-item:".length).replace(/-/g, " ")
      : "";
    const normContent = normalizeVietnameseText(doc.content);

    let score = isErp ? 20 : 0;

    // 1. Exact product title substring inside user command
    if (normTitle.length >= 6 && normCmd.includes(normTitle)) {
      score += 1000 + normTitle.length;
    }

    // 2. Exact product code match
    if (normCode.length >= 3 && normCmd.includes(normCode)) {
      score += 800;
    }

    // 3. Distinctive token overlap against title (higher weight) and content
    const titleTokens = new Set(
      normTitle.split(/[^a-z0-9]+/).filter((t) => t.length >= 2),
    );
    let titleOverlap = 0;
    let contentOverlap = 0;
    for (const tok of cmdTokens) {
      if (titleTokens.has(tok)) {
        titleOverlap++;
        score += 35;
      } else if (normContent.includes(tok)) {
        contentOverlap++;
        score += 10;
      }
    }

    // Require meaningful match (either exact title/code or >= 2 distinctive tokens)
    if (score >= 70 || (titleOverlap + contentOverlap >= 2 && score >= 45)) {
      matches.push({
        doc,
        cleanTitle,
        imageUrls: extractProductImageUrlsFromContent(doc.content),
        score,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, Math.max(1, limit));
}

export function findBestMatchingErpProduct<T extends ErpCandidateDoc>(
  docs: readonly T[],
  commandText: string,
): { doc: T; cleanTitle: string; imageUrls: string[]; score: number } | null {
  return findTopMatchingErpProducts(docs, commandText, 1)[0] ?? null;
}

export interface DynamicJsonColumn {
  key: string;
  label: string;
}

export interface DynamicJsonPreviewRow {
  sku: string;
  title: string;
  priceText: string;
  priceVnd: number | null;
  description: string;
  imageUrls: string[];
  attributes: Record<string, string>;
}

export interface DynamicJsonAnalysisResult {
  columns: DynamicJsonColumn[];
  rows: DynamicJsonPreviewRow[];
  totalCount: number;
  analyzedBy: "ai" | "heuristic";
  imageUsedInAi?: boolean;
  aiStatusReason?: string;
}

const NOISE_KEY_RE =
  /^(?:deleteflg|rawdataflg|isdeleted|deleted|__v|password|token|secret|createdby|updatedby|createdat|updatedat|created_at|updated_at|created_by|updated_by|userid|user_id|tenantid|workspaceid|generatedtime|updatedtime|modifiedtime|postdate|confirmdate|approvedate|createddate|updateddate|relatedid|relateid|related_id|parentid|refid|sourceid|companyid|branchid|staffid|employeeid|createduser|updateduser)$|(?:flg|flag)$/i;

const KNOWN_VI_LABELS: Record<string, string> = {
  area: "Diện tích",
  acreage: "Diện tích",
  dientich: "Diện tích",
  landarea: "Diện tích đất",
  usablearea: "Diện tích sử dụng",
  direction: "Hướng",
  huong: "Hướng",
  realestatedirection: "Hướng",
  realestatekind: "Loại BĐS",
  realestatetype: "Loại hình",
  housenumber: "Số nhà",
  realestatehorizontal: "Mặt tiền (m)",
  realestatehorizon: "Mặt tiền (m)",
  realestatelength: "Chiều dài (m)",
  realestatewidth: "Chiều rộng (m)",
  legal: "Pháp lý",
  phaply: "Pháp lý",
  sohong: "Pháp lý",
  address: "Địa chỉ",
  diachi: "Địa chỉ",
  fulladdress: "Địa chỉ",
  street: "Đường",
  ward: "Phường/Xã",
  district: "Quận/Huyện",
  province: "Tỉnh/TP",
  city: "Thành phố",
  floors: "Số tầng",
  sotang: "Số tầng",
  bedrooms: "Phòng ngủ",
  phongngu: "Phòng ngủ",
  width: "Chiều ngang",
  length: "Chiều dài",
  duration: "Thời lượng",
  schedule: "Lịch học",
  mentor: "Giảng viên",
  instructor: "Giảng viên",
  brand: "Thương hiệu",
  category: "Danh mục",
  stock: "Tồn kho",
  color: "Màu sắc",
  size: "Kích thước",
  status: "Trạng thái",
};

function formatDynamicFieldLabel(key: string): string {
  const compact = key.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  if (KNOWN_VI_LABELS[compact]) return KNOWN_VI_LABELS[compact]!;
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}

function flattenPrimitiveValue(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return sanitizeUntrustedWebText(val.trim());
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) {
    return val
      .slice(0, 4)
      .map((v) => flattenPrimitiveValue(v))
      .filter(Boolean)
      .join(", ");
  }
  if (typeof val === "object") {
    const rec = val as Record<string, unknown>;
    const named = rec.name ?? rec.title ?? rec.label ?? rec.value;
    if (typeof named === "string" || typeof named === "number") {
      return sanitizeUntrustedWebText(String(named).trim());
    }
  }
  return "";
}

function heuristicSchemaMapping(records: Array<Record<string, unknown>>): {
  codeKey: string | null;
  titleKey: string | null;
  priceKey: string | null;
  descriptionKey: string | null;
  imageKey: string | null;
  attributeColumns: DynamicJsonColumn[];
} {
  const keyCounts = new Map<string, number>();
  for (const rec of records.slice(0, 15)) {
    for (const [k, v] of Object.entries(rec)) {
      if (NOISE_KEY_RE.test(k)) continue;
      if (v === null || v === undefined || v === "") continue;
      keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
    }
  }
  const allKeys = Array.from(keyCounts.keys());

  const findByRe = (re: RegExp) => allKeys.find((k) => re.test(k)) ?? null;

  const codeKey = findByRe(/^(?:code|sku|macan|mabds|id|_id)$|(?:code|sku)$/i);
  const titleKey = findByRe(
    /^(?:title|name|ten|tieude|subject|productname|coursename|projectname|realestatename|tenduan)$|(?:title|name)$/i,
  );
  const priceKey = findByRe(/(?:price|gia|tuition|fee|cost|amount|giaban|giathue)/i);
  const descriptionKey = findByRe(/^(?:description|mota|detail|chitiet|content|summary|note|ghichu)$/i);
  const imageKey =
    findByRe(/(?:public.*(?:image|photo|media|img|anh)|(?:image|photo|media|img|anh).*public)/i) ??
    findByRe(/(?:image|photo|hinhanh|gallery|media|thumbnail|avatar|picture|attachments|files)/i);

  const used = new Set(
    [codeKey, titleKey, priceKey, descriptionKey, imageKey].filter(
      (x): x is string => Boolean(x),
    ),
  );

  const attributeColumns: DynamicJsonColumn[] = [];
  for (const k of allKeys) {
    if (used.has(k)) continue;
    const sample = records[0]?.[k];
    if (!flattenPrimitiveValue(sample)) continue;
    attributeColumns.push({ key: k, label: formatDynamicFieldLabel(k) });
    if (attributeColumns.length >= 5) break;
  }

  return {
    codeKey,
    titleKey,
    priceKey,
    descriptionKey,
    imageKey,
    attributeColumns,
  };
}

function parseImageDataUrl(
  dataUrl?: string | null,
): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const trimmed = dataUrl.trim();
  if (trimmed.length > 8_000_000) return null;
  const match =
    /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(
      trimmed,
    );
  if (!match) return null;
  const mimeType = match[1]!.toLowerCase() === "image/jpg" ? "image/jpeg" : match[1]!.toLowerCase();
  const data = match[2]!;
  if (!data) return null;
  return { mimeType, data };
}

async function aiDetectSchemaMapping(params: {
  geminiKey?: string | null;
  openaiKey?: string | null;
  anthropicKey?: string | null;
  records: Array<Record<string, unknown>>;
  referenceImageDataUrl?: string | null;
}): Promise<{
  mapping: {
    codeKey: string | null;
    titleKey: string | null;
    priceKey: string | null;
    descriptionKey: string | null;
    imageKey: string | null;
    attributeColumns: DynamicJsonColumn[];
  } | null;
  imageUsedInAi: boolean;
  reason?: string;
}> {
  if (params.records.length === 0) {
    return { mapping: null, imageUsedInAi: false, reason: "Không có bản ghi mẫu." };
  }
  if (!params.geminiKey && !params.openaiKey && !params.anthropicKey) {
    return {
      mapping: null,
      imageUsedInAi: false,
      reason: "Chưa cấu hình API Key Gemini / OpenAI / Anthropic trong Workspace hoặc ENV.",
    };
  }

  const sampleKeys = Array.from(
    new Set(
      params.records
        .slice(0, 5)
        .flatMap((r) => Object.keys(r))
        .filter((k) => !NOISE_KEY_RE.test(k)),
    ),
  ).slice(0, 45);

  const samplePreview = params.records.slice(0, 2).map((r) => {
    const slim: Record<string, unknown> = {};
    for (const k of sampleKeys) {
      if (r[k] !== undefined && r[k] !== null && r[k] !== "") {
        const val = r[k];
        slim[k] = typeof val === "string" ? val.slice(0, 140) : val;
      }
    }
    return slim;
  });

  const refImage = parseImageDataUrl(params.referenceImageDataUrl);
  const promptText = [
    "Analyze these JSON product/service records and return ONLY valid JSON with exact keys from the input.",
    refImage
      ? "IMPORTANT: A reference product detail screenshot is attached. Cross-reference every label, price, title, code, and specification visible in the screenshot with the JSON keys & sample values so your key mapping and Vietnamese column labels match the real product detail page accurately."
      : "",
    "Schema:",
    '{"codeKey": string|null, "titleKey": string|null, "priceKey": string|null, "descriptionKey": string|null, "imageKey": string|null, "attributeColumns": [{"key": string, "label": "Vietnamese column name"}]}',
    "Pick up to 5 most informative business attributeColumns (exclude codeKey, titleKey, priceKey, descriptionKey, imageKey, timestamps, dates, and internal flags).",
    `Available keys: ${JSON.stringify(sampleKeys)}`,
    `Sample records: ${JSON.stringify(samplePreview)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const validateParsed = (rawText: string) => {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned) as {
      codeKey?: string | null;
      titleKey?: string | null;
      priceKey?: string | null;
      descriptionKey?: string | null;
      imageKey?: string | null;
      attributeColumns?: Array<{ key?: string; label?: string }>;
    };
    const validKeySet = new Set(sampleKeys);
    const cols = Array.isArray(parsed.attributeColumns)
      ? parsed.attributeColumns
          .filter(
            (c): c is { key: string; label: string } =>
              Boolean(c?.key && validKeySet.has(c.key) && c?.label),
          )
          .slice(0, 5)
      : [];
    return {
      codeKey:
        parsed.codeKey && validKeySet.has(parsed.codeKey) ? parsed.codeKey : null,
      titleKey:
        parsed.titleKey && validKeySet.has(parsed.titleKey)
          ? parsed.titleKey
          : null,
      priceKey:
        parsed.priceKey && validKeySet.has(parsed.priceKey)
          ? parsed.priceKey
          : null,
      descriptionKey:
        parsed.descriptionKey && validKeySet.has(parsed.descriptionKey)
          ? parsed.descriptionKey
          : null,
      imageKey:
        parsed.imageKey && validKeySet.has(parsed.imageKey)
          ? parsed.imageKey
          : null,
      attributeColumns: cols,
    };
  };

  let lastReason = "";

  if (params.geminiKey) {
    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [{ text: promptText }];
    if (refImage) {
      parts.push({
        inlineData: {
          mimeType: refImage.mimeType,
          data: refImage.data,
        },
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      refImage ? 20_000 : 12_000,
    );
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(params.geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
              maxOutputTokens: 1200,
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (raw) {
          return {
            mapping: validateParsed(raw),
            imageUsedInAi: Boolean(refImage),
          };
        }
        lastReason = "Gemini trả về kết quả rỗng.";
      } else {
        lastReason = `Gemini HTTP ${res.status}`;
      }
    } catch (err) {
      lastReason = err instanceof Error ? err.message : "Lỗi gọi Gemini";
    } finally {
      clearTimeout(timeout);
    }
  }

  if (params.openaiKey) {
    const content: Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    > = [{ type: "text", text: promptText }];
    if (refImage && params.referenceImageDataUrl) {
      content.push({
        type: "image_url",
        image_url: { url: params.referenceImageDataUrl },
      });
    }
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      refImage ? 20_000 : 12_000,
    );
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.openaiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: "gpt-4o-mini",
          temperature: 0.1,
          response_format: { type: "json_object" },
          max_tokens: 900,
          messages: [{ role: "user", content }],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = data.choices?.[0]?.message?.content?.trim();
        if (raw) {
          return {
            mapping: validateParsed(raw),
            imageUsedInAi: Boolean(refImage),
          };
        }
        lastReason = "OpenAI trả về kết quả rỗng.";
      } else {
        lastReason = `OpenAI HTTP ${res.status}`;
      }
    } catch (err) {
      lastReason = err instanceof Error ? err.message : "Lỗi gọi OpenAI";
    } finally {
      clearTimeout(timeout);
    }
  }

  if (params.anthropicKey) {
    const content: Array<
      | { type: "text"; text: string }
      | {
          type: "image";
          source: { type: "base64"; media_type: string; data: string };
        }
    > = [{ type: "text", text: `${promptText}\nReturn ONLY raw JSON.` }];
    if (refImage) {
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: refImage.mimeType,
          data: refImage.data,
        },
      });
    }
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      refImage ? 20_000 : 12_000,
    );
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": params.anthropicKey,
          "anthropic-version": "2023-06-01",
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: "claude-3-5-sonnet-latest",
          max_tokens: 900,
          temperature: 0.1,
          messages: [{ role: "user", content }],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const raw = data.content?.find((c) => c.type === "text")?.text?.trim();
        if (raw) {
          return {
            mapping: validateParsed(raw),
            imageUsedInAi: Boolean(refImage),
          };
        }
        lastReason = "Anthropic trả về kết quả rỗng.";
      } else {
        lastReason = `Anthropic HTTP ${res.status}`;
      }
    } catch (err) {
      lastReason = err instanceof Error ? err.message : "Lỗi gọi Anthropic";
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    mapping: null,
    imageUsedInAi: false,
    reason: lastReason || "Không thể gọi AI phân tích schema.",
  };
}

export async function analyzeDynamicJsonCatalog(params: {
  payload: unknown;
  geminiKey?: string | null;
  openaiKey?: string | null;
  anthropicKey?: string | null;
  referenceImageDataUrl?: string | null;
}): Promise<DynamicJsonAnalysisResult> {
  const records = extractErpRecordsFromJson(params.payload).slice(0, 120);
  if (records.length === 0) {
    return {
      columns: [],
      rows: [],
      totalCount: 0,
      analyzedBy: "heuristic",
      imageUsedInAi: false,
      aiStatusReason: "File JSON không có bản ghi nào.",
    };
  }

  const aiOutcome = await aiDetectSchemaMapping({
    geminiKey: params.geminiKey,
    openaiKey: params.openaiKey,
    anthropicKey: params.anthropicKey,
    records,
    referenceImageDataUrl: params.referenceImageDataUrl,
  });
  const map = aiOutcome.mapping ?? heuristicSchemaMapping(records);

  const rows: DynamicJsonPreviewRow[] = records.map((rec, idx) => {
    const fallbackNorm = normalizeErpPropertyRecord(rec, idx);
    const sku =
      (map.codeKey ? flattenPrimitiveValue(rec[map.codeKey]) : "") ||
      fallbackNorm.code;

    let title =
      (map.titleKey ? flattenPrimitiveValue(rec[map.titleKey]) : "") ||
      fallbackNorm.title;
    if (/^Sản phẩm SP-/i.test(title) || /^Sản phẩm BDS-/i.test(title)) {
      const descSnippet =
        (map.descriptionKey
          ? flattenPrimitiveValue(rec[map.descriptionKey])
          : "") || fallbackNorm.description;
      if (descSnippet) {
        title = `${descSnippet.slice(0, 90)}${descSnippet.length > 90 ? "..." : ""}`;
      }
    }

    const rawPriceVal = map.priceKey ? rec[map.priceKey] : undefined;
    const parsedStringPrice =
      typeof rawPriceVal === "string" && /^\s*[\d.,]+(?:\s*(?:vnđ|vnd|đ))?\s*$/i.test(rawPriceVal)
        ? Number.parseInt(rawPriceVal.replace(/[^\d]/g, ""), 10)
        : NaN;
    const priceVnd =
      typeof rawPriceVal === "number" &&
      Number.isFinite(rawPriceVal) &&
      rawPriceVal > 1
        ? Math.round(rawPriceVal)
        : Number.isFinite(parsedStringPrice) && parsedStringPrice > 1
          ? parsedStringPrice
          : fallbackNorm.priceVnd;
    const priceText =
      (rawPriceVal !== undefined &&
      rawPriceVal !== null &&
      rawPriceVal !== "" &&
      priceVnd !== null
        ? formatPriceValue(rawPriceVal)
        : "") ||
      fallbackNorm.priceText ||
      "Liên hệ";

    const description =
      (map.descriptionKey
        ? flattenPrimitiveValue(rec[map.descriptionKey])
        : "") || fallbackNorm.description;

    const rawImgUrls =
      map.imageKey && rec[map.imageKey]
        ? extractImageUrls({ ...rec, images: rec[map.imageKey] ?? rec.images })
        : fallbackNorm.imageUrls;
    const imageUrls =
      rawImgUrls.length > 0 ? rawImgUrls : fallbackNorm.imageUrls;

    const attributes: Record<string, string> = {};
    for (const col of map.attributeColumns) {
      const val = flattenPrimitiveValue(rec[col.key]);
      if (val) attributes[col.label] = val.slice(0, 180);
    }

    return {
      sku: sku.slice(0, 60),
      title: title.slice(0, 180),
      priceText,
      priceVnd,
      description: description.slice(0, 1200),
      imageUrls,
      attributes,
    };
  });

  return {
    columns: map.attributeColumns,
    rows,
    totalCount: rows.length,
    analyzedBy: aiOutcome.mapping ? "ai" : "heuristic",
    imageUsedInAi: aiOutcome.imageUsedInAi,
    aiStatusReason: aiOutcome.reason,
  };
}
