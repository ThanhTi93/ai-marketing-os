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
      "Tra cứu tài liệu nội bộ, sản phẩm, bảng giá, FAQ và chính sách trong Kho tri thức của workspace hiện tại.",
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

  return registry;
}
