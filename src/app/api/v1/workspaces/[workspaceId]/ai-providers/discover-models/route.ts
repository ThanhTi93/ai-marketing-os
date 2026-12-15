import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import { decryptSecret } from "@/core/security/encryption";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { getDb } from "@/database";
import { aiAgents, aiProviders } from "@/database/schema";
import { getEnv } from "@/lib/env";
import {
  getAgentSpecialtyMeta,
  rankModelsForAgentRole,
} from "@/modules/agents/model-recommendation";
import {
  getModelDailyLimit,
  getWorkspaceModelUsageToday,
} from "@/modules/agents/model-usage";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

const discoverSchema = z.object({
  provider: z.enum(["gemini", "openai", "anthropic"]),
  apiKey: z.string().trim().optional(),
});

export interface DiscoveredModelInfo {
  id: string;
  displayName: string;
  tier: "lite" | "flash" | "pro";
  suitability: string;
  usedToday?: number;
  dailyLimit?: number;
  usedByCount?: number;
  usedByNames?: string[];
}

export interface AgentModelAssignment {
  agentId: string;
  slug: string;
  name: string;
  department: string;
  recommendedModel: string;
  reason: string;
}

function classifyGeminiTier(id: string): "lite" | "flash" | "pro" {
  const lower = id.toLowerCase();
  if (lower.includes("lite")) return "lite";
  if (lower.includes("pro")) return "pro";
  return "flash";
}

function pickBestModelForRole(
  slug: string,
  provider: string,
  models: DiscoveredModelInfo[],
): { modelId: string; reason: string } {
  const ranked = rankModelsForAgentRole({
    agentSlug: slug,
    provider,
    models,
  });
  const chosen = ranked[0] ?? models[0]!;
  const specialty = getAgentSpecialtyMeta(slug);
  return {
    modelId: chosen.id,
    reason: `${specialty.label}: ${specialty.reason}`,
  };
}

async function fetchGeminiSupportedModels(
  apiKey: string,
): Promise<DiscoveredModelInfo[]> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(apiKey)}`,
    { cache: "no-store" },
  );
  if (!res.ok) {
    throw new ValidationError(
      `API Key Gemini không hợp lệ hoặc không thể đọc danh sách model (HTTP ${res.status}).`,
    );
  }
  const data = (await res.json()) as {
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };
  const out: DiscoveredModelInfo[] = [];
  for (const m of data.models ?? []) {
    const rawName = m.name ?? "";
    const id = rawName.replace(/^models\//, "").trim();
    if (!id) continue;
    const methods = m.supportedGenerationMethods ?? [];
    if (!methods.includes("generateContent")) continue;
    if (
      /(?:^gemma-|learnlm|embedding|imagen|veo|tts|audio|lyria|aqa|robotics|computer-use|antigravity|deep-research|-image|gemini-1\.5|gemini-1\.0|gemini-2\.0-flash-exp)/i.test(
        id,
      )
    ) {
      continue;
    }
    const tier = classifyGeminiTier(id);
    out.push({
      id,
      displayName: m.displayName?.trim() || id,
      tier,
      suitability:
        tier === "lite"
          ? "Nhanh & hạn mức cao (500 lượt/ngày) — Hợp Sales, CSKH & Lọc Lead"
          : tier === "pro"
            ? "Suy luận sâu — Hợp Giám đốc Chiến lược, Nghiên cứu, Phân tích & QA"
            : "Cân bằng sáng tạo & tốc độ — Hợp Viết SEO, Content, Thiết kế & Ý tưởng",
    });
  }

  const priorityOrder = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-2.5-flash",
    "gemini-flash-latest",
    "gemini-3-flash-preview",
  ];
  out.sort((a, b) => {
    const ia = priorityOrder.indexOf(a.id);
    const ib = priorityOrder.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.id.localeCompare(b.id);
  });
  return out;
}

async function fetchOpenAISupportedModels(
  apiKey: string,
): Promise<DiscoveredModelInfo[]> {
  const res = await fetch("https://api.openai.com/v1/models", {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ValidationError(
      `API Key OpenAI không hợp lệ hoặc không đọc được model (HTTP ${res.status}).`,
    );
  }
  const data = (await res.json()) as { data?: Array<{ id?: string }> };
  const chatIds = (data.data ?? [])
    .map((m) => m.id ?? "")
    .filter((id) => /^(?:gpt-4o|gpt-4\.1|gpt-5|o1|o3|o4)/i.test(id))
    .slice(0, 20);
  return chatIds.map((id) => {
    const tier = id.includes("mini") || id.includes("nano") ? "lite" : "flash";
    return {
      id,
      displayName: id,
      tier,
      suitability:
        tier === "lite"
          ? "Nhanh, chi phí thấp — Hợp tác vụ thực thi"
          : "Mạnh mẽ — Hợp Giám đốc & Viết bài",
    };
  });
}

async function fetchAnthropicSupportedModels(
  apiKey: string,
): Promise<DiscoveredModelInfo[]> {
  const res = await fetch("https://api.anthropic.com/v1/models", {
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ValidationError(
      `API Key Anthropic không hợp lệ hoặc không đọc được model (HTTP ${res.status}).`,
    );
  }
  const data = (await res.json()) as {
    data?: Array<{ id?: string; display_name?: string }>;
  };
  return (data.data ?? [])
    .filter((m) => Boolean(m.id))
    .slice(0, 20)
    .map((m) => {
      const id = m.id!;
      const tier = id.includes("haiku") ? "lite" : "pro";
      return {
        id,
        displayName: m.display_name ?? id,
        tier,
        suitability:
          tier === "lite"
            ? "Haiku nhanh, tiết kiệm"
            : "Sonnet/Opus chiến lược & viết lách",
      };
    });
}

/**
 * POST /api/v1/workspaces/[workspaceId]/ai-providers/discover-models
 * Queries the provider's live `/models` API using the provided (or saved) key
 * and maps each of the 18 AI Agents to its best-suited model individually.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "ai-providers:discover-models");
    assertSameOriginForCookieAuth(request);

    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "agents:manage");

    const body = await parseJsonBody(request);
    const parsed = discoverSchema.parse(body);

    const db = getDb();
    let effectiveKey = parsed.apiKey?.trim() || null;
    if (!effectiveKey) {
      const [saved] = await db
        .select({
          encryptedApiKey: aiProviders.encryptedApiKey,
          status: aiProviders.status,
        })
        .from(aiProviders)
        .where(
          and(
            eq(aiProviders.workspaceId, workspaceId),
            eq(aiProviders.provider, parsed.provider),
          ),
        )
        .limit(1);
      if (saved?.encryptedApiKey && saved.status === "active") {
        effectiveKey = decryptSecret(
          saved.encryptedApiKey,
          getEnv().ENCRYPTION_MASTER_KEY,
        );
      }
    }

    if (!effectiveKey) {
      throw new ValidationError(
        `Chưa có API Key cho ${parsed.provider} để kiểm tra danh sách model.`,
      );
    }

    const models =
      parsed.provider === "gemini"
        ? await fetchGeminiSupportedModels(effectiveKey)
        : parsed.provider === "openai"
          ? await fetchOpenAISupportedModels(effectiveKey)
          : await fetchAnthropicSupportedModels(effectiveKey);

    if (models.length === 0) {
      throw new ValidationError(
        `Key ${parsed.provider} hợp lệ nhưng không tìm thấy model chat/text nào khả dụng.`,
      );
    }

    const [agents, usageTodayMap] = await Promise.all([
      db
        .select({
          id: aiAgents.id,
          slug: aiAgents.slug,
          name: aiAgents.name,
          department: aiAgents.department,
          modelName: aiAgents.modelName,
          status: aiAgents.status,
        })
        .from(aiAgents)
        .where(eq(aiAgents.workspaceId, workspaceId)),
      getWorkspaceModelUsageToday(workspaceId),
    ]);

    const agentsByModel = new Map<string, string[]>();
    for (const a of agents) {
      const list = agentsByModel.get(a.modelName) ?? [];
      list.push(a.name);
      agentsByModel.set(a.modelName, list);
    }

    const enrichedModels: DiscoveredModelInfo[] = models.map((m) => {
      const usedByNames = agentsByModel.get(m.id) ?? [];
      return {
        ...m,
        usedToday: usageTodayMap[m.id] ?? 0,
        dailyLimit: getModelDailyLimit(parsed.provider, m.id),
        usedByCount: usedByNames.length,
        usedByNames,
      };
    });

    const assignments: AgentModelAssignment[] = agents.map((a) => {
      const pick = pickBestModelForRole(a.slug, parsed.provider, enrichedModels);
      return {
        agentId: a.id,
        slug: a.slug,
        name: a.name,
        department: a.department,
        recommendedModel: pick.modelId,
        reason: pick.reason,
      };
    });

    return apiSuccess(
      {
        provider: parsed.provider,
        models: enrichedModels,
        assignments,
        usageTodayMap,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
