import "server-only";
import { and, eq } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { decryptSecret } from "@/core/security/encryption";
import { safeHttpsRequest } from "@/core/security/ssrf";
import { getDb } from "@/database";
import { platformIntegrations } from "@/database/schema";
import { getEnv } from "@/lib/env";
import { KnowledgeService } from "@/modules/knowledge/service";
import { sanitizeUntrustedWebText } from "@/modules/knowledge/web-learning";
import type { RequestActor } from "@/types/auth";

const SENSITIVE_COLLECTION_NAMES = new Set([
  "account",
  "accounts",
  "user",
  "users",
  "session",
  "sessions",
  "payment",
  "payments",
  "password",
  "passwords",
  "token",
  "tokens",
  "auth",
  "oauth",
  "secret",
  "secrets",
  "lead",
  "leads",
  "customer",
  "customers",
  "order",
  "orders",
  "invoice",
  "invoices",
  "transaction",
  "transactions",
  "webhook",
  "webhooks",
  "audit_log",
  "audit_logs",
  "admin",
  "admins",
]);

const COLLECTION_LABELS: Record<string, string> = {
  products: "Danh sách Sản phẩm / Hàng hóa",
  categories: "Danh mục Sản phẩm / Dịch vụ",
  services: "Danh sách Dịch vụ",
  offers: "Chương trình Ưu đãi & Khuyến mãi",
  promotions: "Khuyến mãi & Chiến dịch",
  courses: "Danh sách Khóa học / Sản phẩm",
  course_offers: "Ưu đãi & Khuyến mãi",
  mentors: "Đội ngũ Chuyên gia / Giảng viên",
  projects: "Dự án / Case Study / Portfolio",
  reviews: "Đánh giá & Phản hồi Khách hàng",
  testimonials: "Cảm nhận Khách hàng",
  technologies: "Công nghệ / Giải pháp / Tính năng",
  banners: "Banner & Chiến dịch trang chủ",
  blog_posts: "Bài viết Blog SEO hiện có",
  posts: "Bài viết / Tin tức",
  news: "Tin tức & Sự kiện",
  pages: "Trang nội dung công khai",
  faqs: "Câu hỏi thường gặp (FAQ)",
};

function formatCollectionRow(row: Record<string, unknown>, idx: number): string {
  const skipFields = new Set([
    "password",
    "password_hash",
    "encrypted_key",
    "secret",
    "token",
    "id_author",
  ]);
  const lines: string[] = [];
  const headline =
    (typeof row.title === "string" && row.title) ||
    (typeof row.name === "string" && row.name) ||
    (typeof row.full_name === "string" && row.full_name) ||
    `Mục #${idx + 1}`;
  lines.push(`### ${idx + 1}. ${sanitizeUntrustedWebText(headline).slice(0, 180)}`);

  for (const [key, val] of Object.entries(row)) {
    if (skipFields.has(key.toLowerCase()) || val === null || val === undefined) {
      continue;
    }
    if (key === "title" || key === "name") continue;
    let formattedVal = "";
    if (typeof val === "string") {
      formattedVal = sanitizeUntrustedWebText(val).slice(0, 500);
    } else if (typeof val === "number" || typeof val === "boolean") {
      formattedVal = String(val);
    } else if (Array.isArray(val)) {
      formattedVal = sanitizeUntrustedWebText(
        val
          .slice(0, 12)
          .map((item) =>
            typeof item === "object" && item !== null
              ? JSON.stringify(item)
              : String(item),
          )
          .join("; "),
      ).slice(0, 500);
    } else if (typeof val === "object") {
      formattedVal = sanitizeUntrustedWebText(JSON.stringify(val)).slice(0, 400);
    }
    if (formattedVal.trim()) {
      lines.push(`- ${key}: ${formattedVal.trim()}`);
    }
  }
  return lines.join("\n");
}

export interface WebsiteCmsSyncResult {
  siteName: string;
  collectionsSynced: string[];
  totalRowsSynced: number;
  upsertedDocs: number;
  skippedDocs: number;
}

export async function syncWebsiteCmsCollections(params: {
  workspaceId: string;
  integrationId: string;
  actor: RequestActor;
  correlationId: string;
}): Promise<WebsiteCmsSyncResult> {
  const db = getDb();
  const [integration] = await db
    .select()
    .from(platformIntegrations)
    .where(
      and(
        eq(platformIntegrations.workspaceId, params.workspaceId),
        eq(platformIntegrations.id, params.integrationId),
      ),
    )
    .limit(1);

  if (!integration) {
    throw new NotFoundError("Không tìm thấy kết nối Website CMS trong workspace.");
  }
  if (integration.platform !== "website_cms") {
    throw new ValidationError("Chỉ hỗ trợ đồng bộ đa bảng cho kết nối Website CMS.");
  }
  if (integration.mode !== "live" || !integration.endpointUrl) {
    throw new ValidationError(
      "Kết nối Website CMS phải ở chế độ LIVE và có HTTPS Endpoint.",
    );
  }
  if (!integration.encryptedCredentials) {
    throw new ValidationError("Thiếu Bearer Token xác thực cho Website CMS.");
  }

  const creds = JSON.parse(
    decryptSecret(integration.encryptedCredentials, getEnv().ENCRYPTION_MASTER_KEY),
  ) as {
    accessToken?: string;
    username?: string;
    appPassword?: string;
  };

  let authHeader = "";
  if (creds.accessToken?.trim()) {
    authHeader = `Bearer ${creds.accessToken.trim()}`;
  } else if (creds.username?.trim() && creds.appPassword?.trim()) {
    authHeader = `Basic ${Buffer.from(`${creds.username.trim()}:${creds.appPassword.trim()}`).toString("base64")}`;
  } else {
    throw new ValidationError("Thiếu thông tin xác thực Website CMS.");
  }

  const sep = integration.endpointUrl.includes("?") ? "&" : "?";
  const syncUrl = `${integration.endpointUrl}${sep}sync=1`;
  const res = await safeHttpsRequest(syncUrl, {
    method: "GET",
    headers: { Authorization: authHeader },
    timeoutMs: 18_000,
    maxResponseBytes: 2 * 1024 * 1024,
  });

  if (!res.ok) {
    throw new ValidationError(
      `Website CMS trả về HTTP ${res.status} khi đồng bộ dữ liệu.`,
    );
  }

  let parsed: {
    ok?: boolean;
    siteName?: string;
    collections?: Record<string, unknown>;
  };
  try {
    parsed = JSON.parse(res.text) as typeof parsed;
  } catch {
    throw new ValidationError("Website CMS không trả về JSON hợp lệ.");
  }

  const collections = parsed.collections;
  if (!collections || typeof collections !== "object") {
    throw new ValidationError(
      "Endpoint Website CMS chưa hỗ trợ ?sync=1 (thiếu trường collections).",
    );
  }

  const siteName =
    (typeof parsed.siteName === "string" && parsed.siteName.trim()) ||
    integration.displayName ||
    integration.accountIdentifier;

  const kbService = new KnowledgeService();
  const kb = await kbService.ensureNamedKnowledgeBase(params.workspaceId, {
    slug: "website-cms-sync",
    name: `Dữ liệu Website (${siteName})`,
    category: "company",
    description:
      "Kho dữ liệu tự động đồng bộ toàn bộ bảng công khai từ Website CMS (trừ tài khoản/thanh toán).",
  });

  const collectionsSynced: string[] = [];
  let totalRowsSynced = 0;
  let upsertedDocs = 0;
  let skippedDocs = 0;

  for (const [colName, rawRows] of Object.entries(collections)) {
    const normCol = colName.trim().toLowerCase();
    if (!normCol || SENSITIVE_COLLECTION_NAMES.has(normCol)) continue;
    if (!Array.isArray(rawRows) || rawRows.length === 0) continue;

    const rows = rawRows.filter(
      (r): r is Record<string, unknown> => Boolean(r && typeof r === "object"),
    );
    if (rows.length === 0) continue;

    const label = COLLECTION_LABELS[normCol] ?? `Bảng dữ liệu: ${colName}`;
    const body = [
      `# ${label} (${siteName})`,
      `Nguồn: ${integration.accountIdentifier} • Tổng số bản ghi: ${rows.length}`,
      "",
      ...rows.slice(0, 80).map((row, idx) => formatCollectionRow(row, idx)),
    ]
      .join("\n\n")
      .slice(0, 48_000);

    const upRes = await kbService.upsertKnowledgeDocument(
      params.actor,
      params.workspaceId,
      {
        knowledgeBaseId: kb.id,
        title: `[Website ${siteName}] ${label}`,
        content: body,
        sourceType: "website",
        sourceKey: `website_cms:${normCol}`,
        tags: ["website_cms", normCol, integration.accountIdentifier],
      },
      params.correlationId,
    );

    collectionsSynced.push(`${colName} (${rows.length})`);
    totalRowsSynced += rows.length;
    if (upRes.action === "skipped") skippedDocs++;
    else upsertedDocs++;
  }

  await recordAuditLog({
    workspaceId: params.workspaceId,
    actorType: params.actor.type === "user" ? "user" : "service",
    actorId:
      params.actor.type === "user"
        ? params.actor.userId
        : params.actor.serviceAccountId,
    action: "integrations.website_cms_synced",
    resourceType: "platform_integration",
    resourceId: integration.id,
    correlationId: params.correlationId,
    metadata: {
      siteName,
      collectionsSynced,
      totalRowsSynced,
      upsertedDocs,
    },
  });

  return {
    siteName,
    collectionsSynced,
    totalRowsSynced,
    upsertedDocs,
    skippedDocs,
  };
}
