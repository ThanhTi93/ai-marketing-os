import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { reportAgentHandoff } from "@/core/agent-engine/live-telemetry";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { evaluateContentQualityGate } from "@/core/evaluation/quality-gate";
import { recordAuditLog } from "@/core/security/audit";
import { decryptSecret } from "@/core/security/encryption";
import { safeHttpsRequest } from "@/core/security/ssrf";
import { getDb } from "@/database";
import { platformIntegrations } from "@/database/schema";
import { getEnv } from "@/lib/env";
import {
  htmlToCleanMarkdown,
  isWordPressEndpoint,
} from "@/lib/html-to-markdown";
import { AgentService } from "@/modules/agents/service";
import { readWorkspaceGscInsights } from "@/modules/integrations/gsc-reader";
import { KnowledgeService } from "@/modules/knowledge/service";
import { discoverWebsiteSitemapUrls } from "@/modules/knowledge/sitemap-crawler";
import { MarketingRepository } from "@/modules/marketing/repository";
import type { RequestActor } from "@/types/auth";

export const BLOCKED_CMS_COLLECTIONS = new Set([
  "account",
  "accounts",
  "user",
  "users",
  "session",
  "sessions",
  "payment",
  "payments",
  "lead",
  "leads",
  "password",
  "passwords",
  "token",
  "tokens",
  "secret",
  "secrets",
  "auth",
  "oauth",
  "webhook",
  "webhooks",
  "audit_log",
  "audit_logs",
  "role",
  "roles",
  "permission",
  "permissions",
  "admin",
  "admins",
  "transaction",
  "transactions",
  "invoice",
  "invoices",
  "order",
  "orders",
  "customer",
  "customers",
]);

export const ALLOWED_CMS_COLLECTIONS = [
  "blog_posts",
  "products",
  "services",
  "categories",
  "courses",
  "course_offers",
  "mentors",
  "projects",
  "reviews",
  "technologies",
  "banners",
] as const;

export function isAllowedCmsCollection(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return (
    /^[a-z0-9_]{1,64}$/.test(normalized) &&
    !BLOCKED_CMS_COLLECTIONS.has(normalized)
  );
}

export const cmsMutationSchema = z.object({
  action: z.enum(["create", "update"]),
  collection: z
    .string()
    .trim()
    .min(1, "Thiếu tên bảng dữ liệu.")
    .max(64)
    .regex(/^[a-z0-9_]+$/i, "Tên bảng chỉ được chứa chữ cái, số và dấu gạch dưới.")
    .refine(
      (col) => isAllowedCmsCollection(col),
      "Bảng dữ liệu thuộc nhóm bảo mật, không được phép chỉnh sửa từ AI Marketing OS.",
    ),
  id: z.union([z.string().trim().min(1).max(120), z.number()]).optional(),
  slug: z.string().trim().min(1).max(200).optional(),
  data: z
    .record(z.string(), z.unknown())
    .refine(
      (obj) => Object.keys(obj).length > 0,
      "Cần ít nhất 1 trường dữ liệu để thêm hoặc cập nhật.",
    ),
});

export type CmsMutationInput = z.infer<typeof cmsMutationSchema>;

async function resolveCmsIntegrationAuth(
  workspaceId: string,
  integrationId: string,
) {
  const db = getDb();
  const [integration] = await db
    .select()
    .from(platformIntegrations)
    .where(
      and(
        eq(platformIntegrations.workspaceId, workspaceId),
        eq(platformIntegrations.id, integrationId),
      ),
    )
    .limit(1);

  if (!integration) {
    throw new NotFoundError("Không tìm thấy kết nối Website CMS trong workspace.");
  }
  if (integration.platform !== "website_cms") {
    throw new ValidationError("Chỉ hỗ trợ quản lý bảng cho kết nối Website CMS.");
  }
  if (integration.mode !== "live" || !integration.endpointUrl) {
    throw new ValidationError(
      "Kết nối Website CMS phải ở chế độ LIVE và có HTTPS Endpoint.",
    );
  }
  if (!integration.encryptedCredentials) {
    throw new ValidationError("Thiếu Bearer Token xác thực Website CMS.");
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

  return { integration, authHeader };
}

export interface CmsMediaFieldSpec {
  key: string;
  type: "image" | "image_gallery" | "video";
  label: string;
  aspect?: string;
  allowLogo?: boolean;
  maxFiles?: number;
  uploadMode?: "direct" | "presign";
}

export interface CmsCollectionMediaSchema {
  mediaEndpoint?: string;
  mediaFields: CmsMediaFieldSpec[];
}

export async function resolveWebsiteCmsMediaAuth(
  workspaceId: string,
  integrationId: string,
): Promise<{
  mediaEndpointUrl: string;
  authHeader: string;
  siteOrigin: string;
}> {
  const { integration, authHeader } = await resolveCmsIntegrationAuth(
    workspaceId,
    integrationId,
  );
  const parsedEndpoint = new URL(integration.endpointUrl!);
  const mediaEndpointUrl = `${parsedEndpoint.origin}/api/cms/media`;
  return {
    mediaEndpointUrl,
    authHeader,
    siteOrigin: parsedEndpoint.origin,
  };
}

export async function fetchWebsiteCmsCollections(params: {
  workspaceId: string;
  integrationId: string;
}): Promise<{
  siteName: string;
  collections: Record<string, Array<Record<string, unknown>>>;
  mediaEndpoint?: string;
  collectionSchemas?: Record<string, CmsCollectionMediaSchema>;
}> {
  const { integration, authHeader } = await resolveCmsIntegrationAuth(
    params.workspaceId,
    params.integrationId,
  );
  const sep = integration.endpointUrl!.includes("?") ? "&" : "?";
  const res = await safeHttpsRequest(`${integration.endpointUrl!}${sep}sync=1`, {
    method: "GET",
    headers: { Authorization: authHeader },
    timeoutMs: 18_000,
    maxResponseBytes: 2 * 1024 * 1024,
  });
  if (!res.ok) {
    throw new ValidationError(
      `Website CMS trả về HTTP ${res.status} khi đọc danh sách bảng.`,
    );
  }
  let parsed: {
    siteName?: string;
    collections?: Record<string, unknown>;
    mediaEndpoint?: string;
    collectionSchemas?: Record<string, CmsCollectionMediaSchema>;
  };
  try {
    parsed = JSON.parse(res.text) as typeof parsed;
  } catch {
    throw new ValidationError(
      "Website CMS trả về dữ liệu không phải JSON hợp lệ khi đọc danh sách bảng.",
    );
  }
  const cleanCollections: Record<string, Array<Record<string, unknown>>> = {};
  if (parsed.collections && typeof parsed.collections === "object") {
    for (const [col, raw] of Object.entries(parsed.collections)) {
      if (!isAllowedCmsCollection(col)) continue;
      cleanCollections[col] = Array.isArray(raw)
        ? raw.filter(
            (r): r is Record<string, unknown> =>
              Boolean(r && typeof r === "object"),
          )
        : [];
    }
  }
  if (Object.keys(cleanCollections).length === 0) {
    cleanCollections.blog_posts = [];
  }
  const cleanSchemas: Record<string, CmsCollectionMediaSchema> = {};
  if (parsed.collectionSchemas && typeof parsed.collectionSchemas === "object") {
    for (const [col, schema] of Object.entries(parsed.collectionSchemas)) {
      if (!isAllowedCmsCollection(col) || !schema || !Array.isArray(schema.mediaFields)) {
        continue;
      }
      cleanSchemas[col] = {
        mediaEndpoint:
          typeof schema.mediaEndpoint === "string" ? schema.mediaEndpoint : undefined,
        mediaFields: schema.mediaFields.filter(
          (f): f is CmsMediaFieldSpec =>
            Boolean(
              f &&
                typeof f.key === "string" &&
                (f.type === "image" ||
                  f.type === "image_gallery" ||
                  f.type === "video") &&
                typeof f.label === "string",
            ),
        ),
      };
    }
  }
  return {
    siteName:
      parsed.siteName?.trim() ||
      integration.displayName ||
      integration.accountIdentifier,
    collections: cleanCollections,
    mediaEndpoint:
      typeof parsed.mediaEndpoint === "string" ? parsed.mediaEndpoint : undefined,
    collectionSchemas:
      Object.keys(cleanSchemas).length > 0 ? cleanSchemas : undefined,
  };
}

function findReferencedCollectionForFk(
  columnName: string,
  allCollectionNames: string[],
): string | null {
  let entity = "";
  const camelPrefix = /^id([A-Z][A-Za-z0-9]*)$/.exec(columnName);
  const snakePrefix = /^id_([a-z0-9_]+)$/i.exec(columnName);
  const camelSuffix = /^([a-z][a-zA-Z0-9]*)Id$/.exec(columnName);
  const snakeSuffix = /^([a-z0-9_]+)_id$/i.exec(columnName);

  if (camelPrefix?.[1]) entity = camelPrefix[1];
  else if (snakePrefix?.[1]) entity = snakePrefix[1];
  else if (camelSuffix?.[1]) entity = camelSuffix[1];
  else if (snakeSuffix?.[1]) entity = snakeSuffix[1];
  else return null;

  const norm = entity.replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (!norm || norm === "parent" || norm === "external" || norm === "target") {
    return null;
  }

  const candidates = new Set<string>([
    norm,
    `${norm}s`,
    `${norm}es`,
    norm.endsWith("y") ? `${norm.slice(0, -1)}ies` : "",
  ]);

  for (const col of allCollectionNames) {
    const colNorm = col.replace(/[^a-z0-9]/gi, "").toLowerCase();
    if (candidates.has(colNorm)) return col;
  }
  // Fallback: suffix match (e.g. "gallery" -> "ai_galleries")
  for (const col of allCollectionNames) {
    const colNorm = col.replace(/[^a-z0-9]/gi, "").toLowerCase();
    for (const cand of candidates) {
      if (cand && colNorm.endsWith(cand)) return col;
    }
  }
  return null;
}

export function summarizeWebsiteCmsSchema(
  siteName: string,
  collections: Record<string, Array<Record<string, unknown>>>,
  focusCollection?: string,
  userPrompt?: string,
): string {
  const forbidden = new Set(["id", "created_at", "id_author"]);
  const lines: string[] = [];
  const allowedCollectionNames = Object.keys(collections).filter((c) =>
    isAllowedCmsCollection(c),
  );

  for (const [col, rows] of Object.entries(collections)) {
    if (!isAllowedCmsCollection(col)) continue;
    const fieldTypes = new Map<string, string>();
    const categories = new Set<string>();
    const sampleTags = new Set<string>();

    for (const row of rows.slice(0, 25)) {
      for (const [k, v] of Object.entries(row)) {
        if (forbidden.has(k) || v === null || v === undefined) continue;
        if (!fieldTypes.has(k)) {
          const t = Array.isArray(v)
            ? "array"
            : typeof v === "object"
              ? "json"
              : typeof v;
          fieldTypes.set(k, t);
        }
        if (k === "category" && typeof v === "string" && v.trim()) {
          categories.add(v.trim());
        }
        if (k === "tags" && Array.isArray(v)) {
          for (const tag of v) {
            if (typeof tag === "string" && tag.trim() && sampleTags.size < 10) {
              sampleTags.add(tag.trim());
            }
          }
        }
      }
    }

    const colsDesc =
      fieldTypes.size > 0
        ? Array.from(fieldTypes.entries())
            .slice(0, 14)
            .map(([k, t]) => `${k}:${t}`)
            .join(", ")
        : "chưa có bản ghi mẫu";
    const extras: string[] = [];
    if (categories.size > 0) {
      extras.push(
        `category đang dùng=[${Array.from(categories).slice(0, 6).join(", ")}]`,
      );
    }
    if (sampleTags.size > 0) {
      extras.push(
        `tags mẫu=[${Array.from(sampleTags).slice(0, 8).join(", ")}]`,
      );
    }
    lines.push(
      `- Bảng ${col} (${rows.length} dòng) | Cột: ${colsDesc}${extras.length > 0 ? ` | ${extras.join(" ; ")}` : ""}`,
    );
  }

  if (lines.length === 0) return "";

  let focusDetails = "";
  const normFocus = focusCollection?.trim().toLowerCase();
  if (normFocus && collections[normFocus] && collections[normFocus].length > 0) {
    const focusRows = collections[normFocus];
    // 1. Detect foreign-key columns in focusCollection and build real ID lookup tables
    const fkKeys = new Set<string>();
    for (const row of focusRows.slice(0, 25)) {
      for (const k of Object.keys(row)) {
        if (!forbidden.has(k)) fkKeys.add(k);
      }
    }
    const fkLookupLines: string[] = [];
    const matchedParentFilters: Array<{
      fkKey: string;
      refCol: string;
      parentId: string;
      parentLabel: string;
    }> = [];
    const normPrompt = (userPrompt ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");

    for (const colKey of fkKeys) {
      const refCol = findReferencedCollectionForFk(
        colKey,
        allowedCollectionNames.filter((c) => c.toLowerCase() !== normFocus),
      );
      if (!refCol) continue;
      const refRows = collections[refCol] ?? [];
      if (refRows.length === 0) continue;
      const entries = refRows
        .slice(0, 80)
        .map((r) => {
          const rid = r.id;
          const rLabel =
            (typeof r.name === "string" && r.name.trim()) ||
            (typeof r.title === "string" && r.title.trim()) ||
            (typeof r.full_name === "string" && r.full_name.trim()) ||
            (typeof r.slug === "string" && r.slug.trim()) ||
            "";
          if (rid === undefined || rid === null || !rLabel) return "";
          if (normPrompt.length >= 3) {
            const normLabel = rLabel
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/đ/g, "d");
            if (normLabel.length >= 3 && normPrompt.includes(normLabel)) {
              matchedParentFilters.push({
                fkKey: colKey,
                refCol,
                parentId: String(rid),
                parentLabel: rLabel,
              });
            }
          }
          return `id=${String(rid)}: ${rLabel}`;
        })
        .filter(Boolean);
      if (entries.length > 0) {
        fkLookupLines.push(
          `- Cột "${colKey}" → bảng "${refCol}" (${entries.length}/${refRows.length} mục): ${entries.join(" | ")}`,
        );
      }
    }

    const extractRowLabel = (r: Record<string, unknown>) =>
      (typeof r.title === "string" && r.title.trim()) ||
      (typeof r.name === "string" && r.name.trim()) ||
      (typeof r.full_name === "string" && r.full_name.trim()) ||
      "";

    // Scoped existing items matching the exact parent entity mentioned in user's prompt
    const scopedExistingLines: string[] = [];
    for (const pf of matchedParentFilters.slice(0, 3)) {
      const matchingRows = focusRows.filter(
        (r) => String(r[pf.fkKey] ?? "") === pf.parentId,
      );
      const names = matchingRows.map(extractRowLabel).filter(Boolean);
      if (names.length > 0) {
        scopedExistingLines.push(
          `- ĐÃ CÓ thuộc "${pf.parentLabel}" (${pf.fkKey}=${pf.parentId}, ${names.length} bản ghi): ${names.join(", ")}`,
        );
      }
    }

    const existingLabels = focusRows
      .slice(0, 60)
      .map(extractRowLabel)
      .filter(Boolean);

    const compactSamples = focusRows.slice(0, 2).map((row) => {
      const clean: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        if (forbidden.has(k) || v === undefined) continue;
        if (typeof v === "string" && v.length > 220) {
          clean[k] = `${v.slice(0, 220)}...`;
        } else {
          clean[k] = v;
        }
      }
      return clean;
    });

    focusDetails = [
      "",
      fkLookupLines.length > 0
        ? [
            `[BẢNG TRA CỨU KHÓA NGOẠI (FOREIGN KEY) THẬT — BẮT BUỘC CHỌN ĐÚNG ID THEO ĐÚNG TÊN THỰC THỂ]`,
            ...fkLookupLines,
            `QUY TẮC BẮT BUỘC: Phải tra đúng ID từ bảng trên (ví dụ đúng tên phim/danh mục/tác giả người dùng yêu cầu). TUYỆT ĐỐI KHÔNG đoán bừa hoặc copy ID từ bản ghi mẫu. Nếu không tìm thấy thực thể khớp trong danh sách trên, đặt khóa ngoại đó = null.`,
          ].join("\n")
        : "",
      `[DỮ LIỆU ĐÃ TỒN TẠI TRONG BẢNG "${normFocus}" — TUYỆT ĐỐI KHÔNG TẠO HOẶC GỢI Ý TRÙNG]`,
      ...scopedExistingLines,
      existingLabels.length > 0
        ? `Danh sách đã có gần nhất (${existingLabels.length}/${focusRows.length}): ${existingLabels.join(", ")}`
        : "",
      `Bản ghi mẫu thực tế của bảng "${normFocus}" (JSON):`,
      JSON.stringify(compactSamples, null, 2).slice(0, 1500),
    ]
      .filter(Boolean)
      .join("\n");
  }

  return `[Cấu trúc bảng Database Website thật (${siteName}) — AI BẮT BUỘC bám sát cột, category và phong cách dữ liệu này]\n${lines.join("\n")}${focusDetails}`;
}

export async function inspectWorkspaceWebsiteCmsSchema(
  workspaceId: string,
  focusCollection?: string,
  userPrompt?: string,
): Promise<{
  integrationId: string;
  siteName: string;
  schemaSummary: string;
  collectionNames: string[];
  collectionSchemas?: Record<string, CmsCollectionMediaSchema>;
} | null> {
  try {
    const db = getDb();
    const [integration] = await db
      .select({ id: platformIntegrations.id })
      .from(platformIntegrations)
      .where(
        and(
          eq(platformIntegrations.workspaceId, workspaceId),
          eq(platformIntegrations.platform, "website_cms"),
          eq(platformIntegrations.status, "active"),
          eq(platformIntegrations.mode, "live"),
        ),
      )
      .limit(1);
    if (!integration) return null;

    const { siteName, collections, collectionSchemas } =
      await fetchWebsiteCmsCollections({
        workspaceId,
        integrationId: integration.id,
      });
    const schemaSummary = summarizeWebsiteCmsSchema(
      siteName,
      collections,
      focusCollection,
      userPrompt,
    );
    if (!schemaSummary) return null;
    return {
      integrationId: integration.id,
      siteName,
      schemaSummary,
      collectionNames: Object.keys(collections),
      collectionSchemas,
    };
  } catch {
    return null;
  }
}

/**
 * Full-DB server-side duplicate check against Website CMS (?check=1).
 * Scales to 100,000+ rows without putting huge lists into LLM prompts.
 * Gracefully returns [] if the remote CMS does not implement ?check=1.
 */
export async function checkWebsiteCmsDuplicates(params: {
  workspaceId: string;
  integrationId: string;
  collection: string;
  candidateNames: string[];
}): Promise<Array<{ id: string; name: string; slug: string | null }>> {
  const cleanNames = Array.from(
    new Set(params.candidateNames.map((n) => n.trim()).filter(Boolean)),
  ).slice(0, 40);
  if (cleanNames.length === 0 || !isAllowedCmsCollection(params.collection)) {
    return [];
  }
  try {
    const { integration, authHeader } = await resolveCmsIntegrationAuth(
      params.workspaceId,
      params.integrationId,
    );
    const checkUrl = new URL(integration.endpointUrl!);
    checkUrl.searchParams.set("check", "1");
    checkUrl.searchParams.set("collection", params.collection.trim().toLowerCase());
    checkUrl.searchParams.set("names", cleanNames.join(","));

    const res = await safeHttpsRequest(checkUrl.toString(), {
      method: "GET",
      headers: { Authorization: authHeader, Accept: "application/json" },
      timeoutMs: 8_000,
    });
    if (!res.ok) return [];
    const parsed = JSON.parse(res.text) as {
      ok?: boolean;
      matches?: Array<{ id?: string | number; name?: string | null; slug?: string | null }>;
    };
    if (!parsed.ok || !Array.isArray(parsed.matches)) return [];
    return parsed.matches
      .map((m) => ({
        id: String(m.id ?? ""),
        name: String(m.name ?? "").trim(),
        slug: typeof m.slug === "string" ? m.slug : null,
      }))
      .filter((m) => m.name.length > 0 || Boolean(m.slug));
  } catch {
    return [];
  }
}

export const cmsAiReviseSchema = z.object({
  collection: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_]+$/i)
    .refine(
      (col) => isAllowedCmsCollection(col),
      "Bảng dữ liệu thuộc nhóm bảo mật, không được phép giao AI chỉnh sửa.",
    ),
  targetId: z.union([z.string().trim().min(1), z.number()]).optional(),
  currentRecord: z.record(z.string(), z.unknown()),
  instruction: z
    .string()
    .trim()
    .min(5, "Vui lòng nhập yêu cầu chỉnh sửa tối thiểu 5 ký tự cho AI.")
    .max(1000),
});

export type CmsAiReviseInput = z.infer<typeof cmsAiReviseSchema>;

export async function generateAiWebsiteCmsPatch(params: {
  workspaceId: string;
  integrationId: string;
  actor: RequestActor;
  actorPermissions: readonly string[];
  input: CmsAiReviseInput;
  correlationId: string;
}): Promise<{
  proposedData: Record<string, unknown>;
  summary: string;
  agentName: string;
  executionId: string;
  contentItemId: string | null;
  qaScore: number;
  qaVerdict: "PASS" | "REVISE" | "BLOCKED";
  qaIssues: string[];
  pipelineSteps: string[];
}> {
  const { integration } = await resolveCmsIntegrationAuth(
    params.workspaceId,
    params.integrationId,
  );

  const agentService = new AgentService();
  const kbService = new KnowledgeService();
  const [agents, profile] = await Promise.all([
    agentService.listAgents(params.workspaceId),
    kbService.getBusinessProfile(params.workspaceId).catch(() => null),
  ]);

  const chosenAgent =
    agents.find((a) => a.slug === "website-manager" && a.status === "active") ??
    agents.find((a) => a.slug === "content-writer" && a.status === "active") ??
    agents.find((a) => a.slug === "marketing-director" && a.status === "active");

  if (!chosenAgent) {
    throw new NotFoundError(
      "Chưa có AI Website Manager hoặc Content Writer đang hoạt động trong workspace.",
    );
  }

  const seoAgent = agents.find(
    (a) => a.slug === "seo-specialist" && a.status === "active",
  );
  const qaAgent = agents.find(
    (a) => a.slug === "quality-assurance" && a.status === "active",
  );

  const sanitizedCurrent: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params.input.currentRecord)) {
    if (k === "id" || k === "created_at" || k === "id_author") continue;
    sanitizedCurrent[k] = v;
  }

  const isBlog =
    params.input.collection === "blog_posts" ||
    params.input.collection === "posts" ||
    params.input.collection === "news";

  const pipelineSteps: string[] = [];
  let seoBriefContext = "";

  // Step 1: Pre-fetch real Sitemap + GSC + Live CMS Table Schema & run AI SEO Specialist
  if (process.env.NODE_ENV !== "test") {
    const cmsSchemaInfo = await inspectWorkspaceWebsiteCmsSchema(
      params.workspaceId,
      params.input.collection,
    );
    if (cmsSchemaInfo?.schemaSummary) {
      seoBriefContext = cmsSchemaInfo.schemaSummary.slice(0, 4200);
    }
  }

  if (isBlog && process.env.NODE_ENV !== "test") {
    const siteUrl = profile?.brand?.websiteUrl?.trim() || null;
    const [sitemapRes, gscRes] = await Promise.allSettled([
      siteUrl ? discoverWebsiteSitemapUrls(siteUrl, 25) : Promise.resolve(null),
      readWorkspaceGscInsights({
        workspaceId: params.workspaceId,
        days: 28,
        limit: 15,
      }),
    ]);

    const realDataNotes: string[] = seoBriefContext ? [seoBriefContext] : [];
    if (
      sitemapRes.status === "fulfilled" &&
      sitemapRes.value &&
      sitemapRes.value.discoveredUrls.length > 0
    ) {
      realDataNotes.push(
        `Sitemap URL thật (dùng làm Internal Link): ${sitemapRes.value.discoveredUrls.slice(0, 15).join(" | ")}`,
      );
    }
    if (
      gscRes.status === "fulfilled" &&
      gscRes.value &&
      gscRes.value.source !== "not_connected"
    ) {
      const qw = (gscRes.value.quickWins ?? []).slice(0, 6);
      if (qw.length > 0) {
        realDataNotes.push(
          `GSC Quick-Win Top 4-20: ${qw.map((q) => `"${q.query}" (vị trí ${q.position.toFixed(1)}, ${q.impressions} imp)`).join(", ")}`,
        );
      }
    }
    if (realDataNotes.length > 0) {
      pipelineSteps.push("1. Đã nạp Sitemap & GSC thật");
    }

    if (seoAgent) {
      try {
        const seoExec = await agentService.executeAgent({
          actor: params.actor,
          actorPermissions: params.actorPermissions,
          workspaceId: params.workspaceId,
          agentId: seoAgent.id,
          input: {
            input: {
              prompt: `Kiểm toán & lập SEO Brief nâng cấp cho bài viết cũ "${String(sanitizedCurrent.title ?? "")}" theo yêu cầu: "${params.input.instruction}". Chỉ rõ từ khóa chính/phụ, Meta Title (50-65 ký tự), Meta Description (130-160 ký tự), cấu trúc H2/H3 cần bổ sung và 2-4 Internal Link thật từ Sitemap.`,
            },
            context: realDataNotes.join("\n") || undefined,
          },
          correlationId: params.correlationId,
        });
        if (
          seoExec.execution.status === "completed" &&
          seoExec.execution.outputPayload
        ) {
          const sOut = seoExec.execution.outputPayload as Record<
            string,
            unknown
          >;
          seoBriefContext = [
            "--- SEO BRIEF TỪ AI SEO SPECIALIST ---",
            `Từ khóa chính: ${String(sOut.primaryKeyword ?? "")}`,
            `Meta Title gợi ý: ${String(sOut.metaTitle ?? "")}`,
            `Meta Description gợi ý: ${String(sOut.metaDescription ?? "")}`,
            `Slug gợi ý: ${String(sOut.slug ?? "")}`,
            Array.isArray(sOut.headingStructure)
              ? `Dàn ý H2/H3: ${(sOut.headingStructure as unknown[]).join(" | ")}`
              : "",
            Array.isArray(sOut.internalLinkSuggestions)
              ? `Internal Link thật: ${(sOut.internalLinkSuggestions as unknown[]).join(" | ")}`
              : "",
            ...realDataNotes,
          ]
            .filter(Boolean)
            .join("\n")
            .slice(0, 3500);
          pipelineSteps.push("2. AI SEO Specialist đã lập SEO Brief tối ưu");
          reportAgentHandoff({
            workspaceId: params.workspaceId,
            fromSlug: seoAgent.slug,
            fromName: seoAgent.name,
            toSlug: chosenAgent.slug,
            toName: chosenAgent.name,
            type: "handoff",
            message: `🔍 Đã phân tích SEO bài cũ — chuyển sang ${chosenAgent.name} viết lại!`,
          });
        }
      } catch {
        // Non-fatal: continue with raw Sitemap/GSC notes
        seoBriefContext = realDataNotes.join("\n");
      }
    } else {
      seoBriefContext = realDataNotes.join("\n");
    }
  }

  // Step 2: AI Website Manager rewrites the record
  const buildWriterPrompt = (qaFeedback?: string) =>
    [
      `Bạn được giao CHỈNH SỬA trực tiếp 1 bản ghi đang chạy trên Website trong bảng "${params.input.collection}".`,
      `YÊU CẦU TỪ CHỦ DOANH NGHIỆP: "${params.input.instruction}"`,
      qaFeedback
        ? `\n⚠️ PHẢN HỒI BẮT BUỘC TỪ QUALITY GATE (HÃY SỬA TRIỆT ĐỂ):\n${qaFeedback}`
        : "",
      "",
      "DỮ LIỆU BẢN GHI HIỆN TẠI (JSON):",
      JSON.stringify(sanitizedCurrent, null, 2).slice(0, 6500),
      "",
      "QUY TẮC BẮT BUỘC:",
      isBlog
        ? "1. Đây là bài viết Blog SEO: viết lại chuyên sâu 1.200–1.800 từ trường `title`, `body` (HTML sạch chỉ dùng <h2>/<h3>/<p>/<ul>/<table>, TUYỆT ĐỐI KHÔNG đặt thẻ <h1> trong body, có bảng so sánh khách quan + mục FAQ 3-5 câu + 2-4 Internal Link thật <a href> từ Sitemap), `hook` (tóm tắt summary), `metaTitle` (50-65 ký tự), `metaDescription` (130-160 ký tự), `slug` (không dấu nối bằng -)."
        : `1. Đây là bảng dữ liệu "${params.input.collection}": BẮT BUỘC trả về object \`cmsPatch\` chứa đúng các tên cột đã có trong DỮ LIỆU HIỆN TẠI với giá trị mới tối ưu hơn (KHÔNG bịa tên cột mới).`,
      "2. Đối chiếu chính xác Hồ sơ doanh nghiệp & Kho tri thức (giá, dịch vụ, liên hệ thật, tuyệt đối không bịa đặt).",
      "3. Trong `decisionSummary`, tóm tắt ngắn gọn (2-3 câu) những điểm bạn vừa sửa để Chủ doanh nghiệp duyệt cuối qua Approval Gate.",
    ]
      .filter(Boolean)
      .join("\n");

  const mapWriterOutputToPatch = (out: Record<string, unknown>) => {
    const data: Record<string, unknown> = { ...sanitizedCurrent };
    if (
      out.cmsPatch &&
      typeof out.cmsPatch === "object" &&
      !Array.isArray(out.cmsPatch)
    ) {
      for (const [k, v] of Object.entries(
        out.cmsPatch as Record<string, unknown>,
      )) {
        if (k === "id" || k === "created_at" || k === "id_author") continue;
        if (v !== undefined) data[k] = v;
      }
    }
    if (isBlog) {
      if (typeof out.title === "string" && out.title.trim()) {
        data.title = out.title.trim();
      }
      if (typeof out.body === "string" && out.body.trim().length > 20) {
        const cleanBody = out.body
          .replace(/<h1[^>]*>[\s\S]*?<\/h1>\s*/gi, "")
          .trim();
        if ("content" in sanitizedCurrent || !("body" in sanitizedCurrent)) {
          data.content = cleanBody;
        } else {
          data.body = cleanBody;
        }
      }
      if (
        typeof out.hook === "string" &&
        out.hook.trim() &&
        "summary" in sanitizedCurrent
      ) {
        data.summary = out.hook.trim();
      }
      if (typeof out.metaTitle === "string" && out.metaTitle.trim()) {
        if ("meta_title" in sanitizedCurrent) {
          data.meta_title = out.metaTitle.trim().slice(0, 160);
        } else if ("metaTitle" in sanitizedCurrent) {
          data.metaTitle = out.metaTitle.trim().slice(0, 160);
        }
      }
      if (
        typeof out.metaDescription === "string" &&
        out.metaDescription.trim()
      ) {
        if ("meta_description" in sanitizedCurrent) {
          data.meta_description = out.metaDescription.trim().slice(0, 320);
        } else if ("metaDescription" in sanitizedCurrent) {
          data.metaDescription = out.metaDescription.trim().slice(0, 320);
        }
      }
      const existingSlug =
        typeof sanitizedCurrent.slug === "string"
          ? sanitizedCurrent.slug.trim()
          : "";
      if (existingSlug) {
        // Real-world SEO rule: NEVER change the live URL slug when revising an already-published post (avoids 404 & Google index loss)
        data.slug = existingSlug;
      } else if (
        typeof out.slug === "string" &&
        out.slug.trim() &&
        "slug" in sanitizedCurrent
      ) {
        data.slug = out.slug.trim();
      }
      if (
        "tags" in sanitizedCurrent &&
        Array.isArray(out.hashtags) &&
        out.hashtags.length > 0
      ) {
        const cleanTags = Array.from(
          new Set(
            out.hashtags
              .map((t) =>
                String(t)
                  .replace(/^#+/, "")
                  .replace(/[_-]+/g, " ")
                  .replace(/\s+/g, " ")
                  .trim()
                  .toLowerCase(),
              )
              .filter((t) => t.length >= 2 && t.length <= 40),
          ),
        ).slice(0, 5);
        if (cleanTags.length > 0) {
          data.tags = cleanTags;
        }
      }
    }
    return data;
  };

  let execRes = await agentService.executeAgent({
    actor: params.actor,
    actorPermissions: params.actorPermissions,
    workspaceId: params.workspaceId,
    agentId: chosenAgent.id,
    input: {
      input: { prompt: buildWriterPrompt(), channel: "website" },
      context: seoBriefContext || undefined,
    },
    correlationId: params.correlationId,
  });

  if (
    execRes.execution.status !== "completed" ||
    !execRes.execution.outputPayload
  ) {
    throw new ValidationError(
      execRes.execution.errorMessage ??
        "AI chưa thể chỉnh sửa bản ghi này. Vui lòng thử lại.",
    );
  }

  let out = execRes.execution.outputPayload as Record<string, unknown>;
  let proposedData = mapWriterOutputToPatch(out);
  pipelineSteps.push(`${pipelineSteps.length + 1}. ${chosenAgent.name} đã viết bản cập nhật`);

  // Step 3: Quality Gate 100-point audit (+ 1 auto-revise loop if < 85 or REVISE)
  const evaluatePatch = (
    draftOut: Record<string, unknown>,
    patchData: Record<string, unknown>,
  ) =>
    evaluateContentQualityGate({
      channel: "website",
      title: String(patchData.title ?? draftOut.title ?? ""),
      hook: String(draftOut.hook ?? patchData.summary ?? ""),
      body: String(patchData.content ?? patchData.body ?? draftOut.body ?? JSON.stringify(patchData)),
      cta: String(draftOut.cta ?? ""),
      hashtags: Array.isArray(draftOut.hashtags)
        ? draftOut.hashtags.map(String)
        : [],
      seoMeta: {
        metaTitle: String(patchData.meta_title ?? patchData.metaTitle ?? draftOut.metaTitle ?? ""),
        metaDescription: String(
          patchData.meta_description ?? patchData.metaDescription ?? draftOut.metaDescription ?? "",
        ),
        slug: String(patchData.slug ?? draftOut.slug ?? ""),
      },
      brandWebsiteUrl: profile?.brand?.websiteUrl ?? null,
    });

  let qaEval = evaluatePatch(out, proposedData);
  if (
    isBlog &&
    process.env.NODE_ENV !== "test" &&
    (qaEval.totalScore < 85 || qaEval.finalDecision === "REVISE")
  ) {
    const feedback = qaEval.issues
      .map((i, idx) => `${idx + 1}. [${i.severity}] ${i.description} → ${i.suggestion}`)
      .join("\n");
    if (qaAgent) {
      reportAgentHandoff({
        workspaceId: params.workspaceId,
        fromSlug: qaAgent.slug,
        fromName: qaAgent.name,
        toSlug: chosenAgent.slug,
        toName: chosenAgent.name,
        type: "revise",
        message: `🛡️ QA chấm ${qaEval.totalScore}/100đ — yêu cầu ${chosenAgent.name} sửa lại 1 vòng!`,
      });
    }
    try {
      const retryExec = await agentService.executeAgent({
        actor: params.actor,
        actorPermissions: params.actorPermissions,
        workspaceId: params.workspaceId,
        agentId: chosenAgent.id,
        input: {
          input: { prompt: buildWriterPrompt(feedback), channel: "website" },
          context: seoBriefContext || undefined,
        },
        correlationId: params.correlationId,
      });
      if (
        retryExec.execution.status === "completed" &&
        retryExec.execution.outputPayload
      ) {
        execRes = retryExec;
        out = retryExec.execution.outputPayload as Record<string, unknown>;
        proposedData = mapWriterOutputToPatch(out);
        qaEval = evaluatePatch(out, proposedData);
        pipelineSteps.push(
          `${pipelineSteps.length + 1}. QA Gate tự yêu cầu sửa vòng 2 → đạt ${qaEval.totalScore}/100đ`,
        );
      }
    } catch {
      // Keep first revision
    }
  } else {
    pipelineSteps.push(
      `${pipelineSteps.length + 1}. Quality Gate 100đ đã chấm: ${qaEval.totalScore}/100đ (${qaEval.finalDecision.toUpperCase()})`,
    );
  }

  const qaVerdict: "PASS" | "REVISE" | "BLOCKED" = qaEval.finalDecision;

  const summary =
    (typeof out.decisionSummary === "string" && out.decisionSummary.trim()) ||
    execRes.execution.decisionSummary ||
    `${chosenAgent.name} đã đề xuất bản cập nhật mới — vui lòng kiểm tra và bấm xác nhận.`;

  // Step 4: Save the revised draft into Content Studio so the user can visually preview, QA-inspect, approve, and update live Website identically to the creation flow!
  let contentItemId: string | null = null;
  try {
    const marketingRepo = new MarketingRepository();
    const studioTitle =
      (typeof proposedData.title === "string" && proposedData.title.trim()) ||
      (typeof proposedData.name === "string" && proposedData.name.trim()) ||
      (typeof out.title === "string" && out.title.trim()) ||
      `Cập nhật ${params.input.collection} #${String(params.input.targetId ?? "")}`;
    const studioHook =
      (typeof out.hook === "string" && out.hook.trim()) ||
      (typeof proposedData.summary === "string" && proposedData.summary.trim()) ||
      "";
    const studioBody =
      (typeof proposedData.content === "string" && proposedData.content.trim()) ||
      (typeof proposedData.body === "string" && proposedData.body.trim()) ||
      (typeof out.body === "string" && out.body.trim()) ||
      JSON.stringify(proposedData, null, 2);
    const studioCta =
      (typeof out.cta === "string" && out.cta.trim()) || "";
    const studioHashtags = Array.isArray(out.hashtags)
      ? out.hashtags.map(String)
      : [];
    const targetSlug =
      (typeof params.input.currentRecord.slug === "string" &&
        params.input.currentRecord.slug.trim()) ||
      (typeof proposedData.slug === "string" && proposedData.slug.trim()) ||
      (typeof out.slug === "string" && out.slug.trim()) ||
      undefined;
    const resolvedTargetId =
      params.input.targetId ??
      (typeof params.input.currentRecord.id === "string" ||
      typeof params.input.currentRecord.id === "number"
        ? params.input.currentRecord.id
        : undefined);

    const createdStudio = await marketingRepo.createContentWithInitialVersion({
      workspaceId: params.workspaceId,
      campaignId: null,
      ideaId: null,
      title: studioTitle.slice(0, 240),
      channel: "website",
      hook: studioHook.slice(0, 1000),
      body: studioBody,
      cta: studioCta.slice(0, 1000),
      hashtags: studioHashtags,
      seoMeta: {
        primaryKeyword:
          typeof out.focusKeyword === "string" && out.focusKeyword.trim()
            ? out.focusKeyword.trim().slice(0, 120)
            : undefined,
        metaTitle:
          typeof proposedData.meta_title === "string"
            ? proposedData.meta_title.slice(0, 160)
            : typeof out.metaTitle === "string"
              ? out.metaTitle.slice(0, 160)
              : undefined,
        metaDescription:
          typeof proposedData.meta_description === "string"
            ? proposedData.meta_description.slice(0, 320)
            : typeof out.metaDescription === "string"
              ? out.metaDescription.slice(0, 320)
              : undefined,
        slug: targetSlug,
        cmsUpdateTarget: {
          integrationId: integration.id,
          collection: params.input.collection,
          targetId: resolvedTargetId,
          slug: targetSlug,
          siteName: integration.displayName || integration.accountIdentifier,
          proposedData,
        },
      },
      createdByType: "agent",
      createdById: chosenAgent.id,
      createdByUserId:
        params.actor.type === "user" ? params.actor.userId : null,
      executionId: execRes.execution.id,
    });

    const nextStatus =
      qaVerdict === "PASS"
        ? "pending_approval"
        : qaVerdict === "BLOCKED"
          ? "blocked"
          : "revise";
    await marketingRepo.recordReviewAndUpdateStatus({
      workspaceId: params.workspaceId,
      contentItemId: createdStudio.item.id,
      contentVersion: createdStudio.version.version,
      reviewerType: "quality_gate",
      reviewerId: qaAgent?.id ?? "quality-gate-v1",
      totalScore: qaEval.totalScore,
      criteriaScores: qaEval.criteriaScores,
      strengths: qaEval.strengths,
      issues: qaEval.issues,
      hasCriticalViolation: qaEval.hasCriticalViolation,
      finalDecision: qaVerdict,
      nextStatus,
      executionId: execRes.execution.id,
      createPendingApproval: qaVerdict === "PASS",
      requestedByType: params.actor.type === "user" ? "user" : "agent",
      requestedById:
        params.actor.type === "user" ? params.actor.userId : chosenAgent.id,
    });

    contentItemId = createdStudio.item.id;
    pipelineSteps.push(
      `${pipelineSteps.length + 1}. Đã lưu vào Content Studio (trạng thái: ${nextStatus === "pending_approval" ? "Chờ bạn duyệt" : nextStatus})`,
    );
  } catch {
    // Non-fatal: still return proposedData so user isn't blocked if Studio insert fails
  }

  return {
    proposedData,
    summary,
    agentName: chosenAgent.name,
    executionId: execRes.execution.id,
    contentItemId,
    qaScore: qaEval.totalScore,
    qaVerdict,
    qaIssues: qaEval.issues.map((i) => i.description),
    pipelineSteps,
  };
}

export async function mutateWebsiteCmsCollection(params: {
  workspaceId: string;
  integrationId: string;
  actor: RequestActor;
  input: CmsMutationInput;
  correlationId: string;
}) {
  if (params.actor.type !== "user") {
    throw new ForbiddenError(
      "Thay đổi dữ liệu trực tiếp trên Database Website bắt buộc phải có nhân sự (User) phê duyệt.",
    );
  }

  if (
    params.input.action === "update" &&
    params.input.id === undefined &&
    !params.input.slug
  ) {
    throw new ValidationError("Cập nhật bản ghi bắt buộc phải có id hoặc slug.");
  }

  const { integration, authHeader } = await resolveCmsIntegrationAuth(
    params.workspaceId,
    params.integrationId,
  );

  const method = params.input.action === "create" ? "POST" : "PATCH";
  const colLower = params.input.collection.trim().toLowerCase();
  const isBlogCol =
    colLower === "blog_posts" || colLower === "posts" || colLower === "news";
  const normalizedData: Record<string, unknown> = { ...params.input.data };
  if (isBlogCol && !isWordPressEndpoint(integration.endpointUrl)) {
    if (typeof normalizedData.content === "string") {
      normalizedData.content = htmlToCleanMarkdown(normalizedData.content);
    }
    if (typeof normalizedData.body === "string") {
      normalizedData.body = htmlToCleanMarkdown(normalizedData.body);
    }
  }
  const bodyStr = JSON.stringify({
    collection: params.input.collection,
    ...(params.input.id !== undefined ? { id: params.input.id } : {}),
    ...(params.input.slug ? { slug: params.input.slug } : {}),
    data: normalizedData,
  });

  const res = await safeHttpsRequest(integration.endpointUrl!, {
    method,
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(bodyStr)),
    },
    body: bodyStr,
    timeoutMs: 18_000,
    maxResponseBytes: 1024 * 1024,
  });

  if (!res.ok) {
    throw new ValidationError(
      `Website CMS từ chối thao tác ${method} (HTTP ${res.status}): ${res.text.slice(0, 220)}`,
    );
  }

  let responseData: Record<string, unknown> = {};
  try {
    responseData = JSON.parse(res.text) as Record<string, unknown>;
  } catch {
    responseData = { ok: true };
  }

  await recordAuditLog({
    workspaceId: params.workspaceId,
    actorType: "user",
    actorId: params.actor.userId,
    action: "integrations.website_cms_mutated",
    resourceType: "platform_integration",
    resourceId: integration.id,
    correlationId: params.correlationId,
    ipAddress: params.actor.ipAddress,
    metadata: {
      collection: params.input.collection,
      mutationAction: params.input.action,
      targetId: params.input.id ?? params.input.slug ?? null,
    },
  });

  return {
    ok: true,
    collection: params.input.collection,
    action: params.input.action,
    result: responseData,
  };
}
