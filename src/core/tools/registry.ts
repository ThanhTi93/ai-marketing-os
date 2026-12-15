import "server-only";
import { z } from "zod";
import type { Permission } from "@/config/permissions";
import { ForbiddenError, ValidationError } from "@/core/errors/app-error";
import { assertSafeOutboundUrl } from "@/core/security/ssrf";

export interface ToolExecutionContext {
  workspaceId: string;
  workspaceName?: string;
  workspaceTimezone?: string;
  agentId: string;
  actorPermissions: readonly string[];
  searchKnowledge?: (
    query: string,
    limit?: number,
  ) => Promise<Array<{ documentTitle: string; content: string; score: number }>>;
  searchWebNews?: (
    query: string,
    maxItems?: number,
  ) => Promise<
    Array<{ title: string; source: string; pubDate: string; link: string }>
  >;
  readWebsiteSitemap?: (
    websiteUrl?: string,
    maxUrls?: number,
  ) => Promise<{
    websiteUrl: string | null;
    discoveredUrls: string[];
    note: string;
  }>;
  listRecentContents?: (
    channel?: string,
    limit?: number,
  ) => Promise<
    Array<{
      title: string;
      channel: string;
      status: string;
      hook: string;
      updatedAt: string;
    }>
  >;
  lookupCrmLeads?: (
    query?: string,
    limit?: number,
  ) => Promise<
    Array<{
      name: string;
      stage: string;
      score: number;
      source: string;
      interest: string;
    }>
  >;
  readGscInsights?: (
    days?: number,
    limit?: number,
  ) => Promise<{
    source: "gsc_live" | "workspace_seo_db" | "not_connected";
    siteUrl: string | null;
    topQueries: Array<{
      query: string;
      clicks: number;
      impressions: number;
      ctr: number;
      position: number;
    }>;
    quickWins: Array<{
      query: string;
      impressions: number;
      position: number;
      ctr: number;
    }>;
    note: string;
  }>;
  readWebpageContent?: (url: string) => Promise<{
    url: string;
    ok: boolean;
    title: string;
    metaDescription: string;
    headings: string[];
    excerpt: string;
    note: string;
  }>;
  readChannelAnalytics?: (days?: number) => Promise<{
    periodDays: number;
    contentByChannel: Record<string, { total: number; published: number }>;
    leads: {
      total: number;
      hot: number;
      warm: number;
      pendingHandoffs: number;
    };
    aiUsage: {
      executions: number;
      estimatedCostUsd: number;
    };
  }>;
}

export interface AgentToolDefinition<
  TInput extends z.ZodTypeAny = z.ZodTypeAny,
  TOutput = Record<string, unknown>,
> {
  name: string;
  description: string;
  requiredPermission: Permission;
  inputSchema: TInput;
  parametersJsonSchema: Record<string, unknown>;
  execute: (
    input: z.infer<TInput>,
    ctx: ToolExecutionContext,
  ) => Promise<TOutput>;
}

const FORBIDDEN_SELF_MUTATION_PATTERNS =
  /(system[_-]?prompt|permission|allowed[_-]?tools|budget|role|privilege|delete[_-]?workspace)/i;

export class ToolRegistry {
  private readonly tools = new Map<string, AgentToolDefinition>();

  register<TInput extends z.ZodTypeAny, TOutput>(
    tool: AgentToolDefinition<TInput, TOutput>,
  ): void {
    if (FORBIDDEN_SELF_MUTATION_PATTERNS.test(tool.name)) {
      throw new ValidationError(
        `Không được phép đăng ký tool có khả năng tự thay đổi quyền hoặc system prompt: ${tool.name}`,
      );
    }
    this.tools.set(tool.name, tool as unknown as AgentToolDefinition);
  }

  get(name: string): AgentToolDefinition | undefined {
    return this.tools.get(name);
  }

  listAvailable(): Array<{
    name: string;
    description: string;
    requiredPermission: Permission;
  }> {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      requiredPermission: t.requiredPermission,
    }));
  }

  /**
   * Code-enforced tool permission gateway:
   * Agents can NEVER invoke a tool outside their explicit `allowedTools` allowlist
   * or without the required workspace permission.
   */
  async executeWithGuard(params: {
    toolName: string;
    rawInput: unknown;
    allowedTools: readonly string[];
    agentPermissions: readonly string[];
    ctx: ToolExecutionContext;
  }): Promise<Record<string, unknown>> {
    const { toolName, rawInput, allowedTools, agentPermissions, ctx } = params;

    if (FORBIDDEN_SELF_MUTATION_PATTERNS.test(toolName)) {
      throw new ForbiddenError(
        `Tool '${toolName}' bị chặn vĩnh viễn bởi chính sách chống tự sửa quyền hạn Agent.`,
      );
    }

    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new ForbiddenError(`Tool '${toolName}' không tồn tại trong hệ thống.`);
    }

    if (!allowedTools.includes(toolName)) {
      throw new ForbiddenError(
        `Agent không được cấp quyền sử dụng tool '${toolName}'.`,
      );
    }

    const hasAgentPerm =
      agentPermissions.includes("*") ||
      agentPermissions.includes(tool.requiredPermission);
    const hasActorPerm =
      ctx.actorPermissions.includes("*") ||
      ctx.actorPermissions.includes(tool.requiredPermission);

    if (!hasAgentPerm || !hasActorPerm) {
      throw new ForbiddenError(
        `Thiếu quyền '${tool.requiredPermission}' để thực thi tool '${toolName}'.`,
      );
    }

    const parsedInput = tool.inputSchema.safeParse(rawInput);
    if (!parsedInput.success) {
      throw new ValidationError(
        `Tham số truyền vào tool '${toolName}' không hợp lệ.`,
      );
    }

    return (await tool.execute(parsedInput.data, ctx)) as Record<
      string,
      unknown
    >;
  }
}

export function createDefaultToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();

  registry.register({
    name: "workspace_context_reader",
    description:
      "Đọc thông tin cơ bản (tên, múi giờ) của workspace hiện tại để đồng bộ ngữ cảnh.",
    requiredPermission: "workspace:read",
    inputSchema: z.object({}),
    parametersJsonSchema: { type: "object", properties: {} },
    execute: async (_input, ctx) => ({
      workspaceId: ctx.workspaceId,
      workspaceName: ctx.workspaceName ?? "Workspace hiện tại",
      timezone: ctx.workspaceTimezone ?? "Asia/Ho_Chi_Minh",
    }),
  });

  registry.register({
    name: "content_length_analyzer",
    description:
      "Phân tích số từ, số ký tự, số hashtag và kiểm tra dấu hiệu CTA của một đoạn nội dung.",
    requiredPermission: "agents:execute",
    inputSchema: z.object({
      text: z.string().min(1).max(20_000),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Nội dung văn bản cần phân tích" },
      },
      required: ["text"],
    },
    execute: async ({ text }) => {
      const words = text.trim().split(/\s+/).filter(Boolean);
      const hashtags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
      const hasCallToAction =
        /(đăng ký|nhắn tin|inbox|liên hệ|mua ngay|nhận ngay|tải ngay|truy cập|comment|bình luận)/i.test(
          text,
        );
      return {
        characterCount: text.length,
        wordCount: words.length,
        hashtagCount: hashtags.length,
        hashtags: hashtags.slice(0, 15),
        hasCallToAction,
      };
    },
  });

  registry.register({
    name: "url_safety_checker",
    description:
      "Kiểm tra URL nguồn tham khảo có hợp lệ và an toàn SSRF hay không.",
    requiredPermission: "agents:execute",
    inputSchema: z.object({
      url: z.string().min(1).max(2048),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL cần kiểm tra an toàn" },
      },
      required: ["url"],
    },
    execute: async ({ url }) => {
      try {
        const safe = assertSafeOutboundUrl(url);
        return { safe: true, hostname: safe.hostname, protocol: safe.protocol };
      } catch (err) {
        return {
          safe: false,
          reason: err instanceof Error ? err.message : "URL không an toàn",
        };
      }
    },
  });

  registry.register({
    name: "knowledge_base_search",
    description:
      "Tra cứu tài liệu nội bộ, sản phẩm, bảng giá, FAQ và chính sách trong Kho tri thức của workspace hiện tại (kết hợp từ khóa + ngữ nghĩa vector).",
    requiredPermission: "knowledge:read",
    inputSchema: z.object({
      query: z.string().trim().min(2).max(500),
      limit: z.number().int().min(1).max(10).default(5),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khóa hoặc câu hỏi cần tra cứu" },
        limit: { type: "number", description: "Số đoạn trích tối đa (1-10)" },
      },
      required: ["query"],
    },
    execute: async ({ query, limit }, ctx) => {
      if (!ctx.searchKnowledge) {
        return { matches: [], note: "Chưa có nguồn tri thức khả dụng." };
      }
      const matches = await ctx.searchKnowledge(query, limit);
      return { matches, count: matches.length };
    },
  });

  // --- Pro VIP Specialist Tools ---
  registry.register({
    name: "web_news_search",
    description:
      "Tìm kiếm tin tức & xu hướng mới nhất trên Internet (tiếng Việt) theo chủ đề để hỗ trợ nghiên cứu thị trường và bắt trend.",
    requiredPermission: "knowledge:read",
    inputSchema: z.object({
      query: z.string().trim().min(2).max(140),
      maxItems: z.number().int().min(1).max(8).default(5),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khóa chủ đề cần tìm tin mới" },
        maxItems: { type: "number", description: "Số bài viết tối đa (1-8)" },
      },
      required: ["query"],
    },
    execute: async ({ query, maxItems }, ctx) => {
      if (!ctx.searchWebNews) {
        return { items: [], note: "Chưa bật bộ tìm kiếm tin tức Internet." };
      }
      const items = await ctx.searchWebNews(query, maxItems);
      return { items, count: items.length, trustTier: "web_unverified" };
    },
  });

  registry.register({
    name: "website_sitemap_reader",
    description:
      "Đọc danh sách các trang/bài viết hiện có từ sitemap.xml của website doanh nghiệp để tránh viết trùng chủ đề và tìm link nội bộ (internal link).",
    requiredPermission: "knowledge:read",
    inputSchema: z.object({
      websiteUrl: z.string().trim().url().max(300).optional(),
      maxUrls: z.number().int().min(1).max(40).default(20),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        websiteUrl: {
          type: "string",
          description: "URL website (để trống để tự lấy website trong Hồ sơ doanh nghiệp)",
        },
        maxUrls: { type: "number", description: "Số URL tối đa cần đọc (1-40)" },
      },
    },
    execute: async ({ websiteUrl, maxUrls }, ctx) => {
      if (!ctx.readWebsiteSitemap) {
        return {
          websiteUrl: null,
          discoveredUrls: [],
          note: "Chưa cấu hình trình đọc Sitemap.",
        };
      }
      return ctx.readWebsiteSitemap(websiteUrl, maxUrls);
    },
  });

  registry.register({
    name: "recent_content_reader",
    description:
      "Xem danh sách các bài viết gần đây trong workspace (đã duyệt, đã đăng hoặc bản nháp) để tránh lặp chủ đề và giữ đồng nhất văn phong.",
    requiredPermission: "content:read",
    inputSchema: z.object({
      channel: z.string().trim().max(40).optional(),
      limit: z.number().int().min(1).max(15).default(8),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        channel: {
          type: "string",
          description: "Lọc theo kênh (website_seo, facebook, tiktok, zalo, email)",
        },
        limit: { type: "number", description: "Số bài gần nhất (1-15)" },
      },
    },
    execute: async ({ channel, limit }, ctx) => {
      if (!ctx.listRecentContents) {
        return { items: [], note: "Chưa có dữ liệu nội dung gần đây." };
      }
      const items = await ctx.listRecentContents(channel, limit);
      return { items, count: items.length };
    },
  });

  registry.register({
    name: "crm_lead_lookup",
    description:
      "Tra cứu danh sách khách hàng tiềm năng (Lead), điểm BANT và giai đoạn CRM trong workspace để tư vấn bán hàng & CSKH sát thực tế.",
    requiredPermission: "leads:read",
    inputSchema: z.object({
      query: z.string().trim().max(120).optional(),
      limit: z.number().int().min(1).max(10).default(5),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Tên hoặc nhu cầu khách hàng cần tìm" },
        limit: { type: "number", description: "Số lead tối đa (1-10)" },
      },
    },
    execute: async ({ query, limit }, ctx) => {
      if (!ctx.lookupCrmLeads) {
        return { leads: [], note: "Chưa có dữ liệu CRM trong workspace." };
      }
      const leads = await ctx.lookupCrmLeads(query, limit);
      return { leads, count: leads.length };
    },
  });

  registry.register({
    name: "gsc_analytics_reader",
    description:
      "Đọc dữ liệu tìm kiếm Google Search Console (GSC) thật hoặc dữ liệu SEO của workspace: từ khóa top, lượt hiển thị, CTR và cơ hội SEO Quick-Win (top 4-15).",
    requiredPermission: "analytics:read",
    inputSchema: z.object({
      days: z.number().int().min(7).max(90).default(28),
      limit: z.number().int().min(1).max(25).default(15),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Số ngày thống kê gần nhất (7-90)" },
        limit: { type: "number", description: "Số từ khóa tối đa (1-25)" },
      },
    },
    execute: async ({ days, limit }, ctx) => {
      if (!ctx.readGscInsights) {
        return {
          source: "not_connected",
          siteUrl: null,
          topQueries: [],
          quickWins: [],
          note: "Chưa bật bộ đọc dữ liệu Google Search Console.",
        };
      }
      return ctx.readGscInsights(days, limit);
    },
  });

  registry.register({
    name: "webpage_content_reader",
    description:
      "Đọc nội dung công khai của một trang web/landing page/đối thủ (qua HTTPS an toàn chống SSRF): trích xuất Title, Meta Description, hệ thống Heading H1-H3 và đoạn nội dung chính để phân tích đối thủ hoặc kiểm toán CRO.",
    requiredPermission: "knowledge:read",
    inputSchema: z.object({
      url: z.string().trim().url().max(400),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Đường dẫn HTTPS công khai cần đọc nội dung",
        },
      },
      required: ["url"],
    },
    execute: async ({ url }, ctx) => {
      if (!ctx.readWebpageContent) {
        return {
          url,
          ok: false,
          title: "",
          metaDescription: "",
          headings: [],
          excerpt: "",
          note: "Chưa bật bộ đọc nội dung trang web.",
        };
      }
      return ctx.readWebpageContent(url);
    },
  });

  registry.register({
    name: "channel_analytics_reader",
    description:
      "Đọc số liệu tổng hợp thực tế của workspace theo từng kênh (Facebook, Website, TikTok), phễu khách hàng tiềm năng (HOT/WARM, chờ bàn giao) và chi phí vận hành AI trong N ngày gần nhất.",
    requiredPermission: "analytics:read",
    inputSchema: z.object({
      days: z.number().int().min(7).max(90).default(30),
    }),
    parametersJsonSchema: {
      type: "object",
      properties: {
        days: {
          type: "number",
          description: "Số ngày thống kê gần nhất (7-90, mặc định 30)",
        },
      },
    },
    execute: async ({ days }, ctx) => {
      if (!ctx.readChannelAnalytics) {
        return {
          periodDays: days,
          contentByChannel: {},
          leads: { total: 0, hot: 0, warm: 0, pendingHandoffs: 0 },
          aiUsage: { executions: 0, estimatedCostUsd: 0 },
          note: "Chưa có bộ đọc số liệu tổng hợp kênh.",
        };
      }
      return ctx.readChannelAnalytics(days);
    },
  });

  return registry;
}
