import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { NotFoundError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { getDb } from "@/database";
import {
  agentEvaluations,
  agentExecutions,
  aiAgents,
  brands,
  knowledgeDocuments,
} from "@/database/schema";
import { buildAgentLearningPlan } from "@/modules/knowledge/agent-curriculum";
import { KnowledgeService } from "@/modules/knowledge/service";
import { fetchWebKnowledgeDigest } from "@/modules/knowledge/web-learning";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; agentId: string }>;
}

const triggerLearnSchema = z.object({
  topic: z.string().trim().max(160).optional(),
});

/**
 * GET /api/v1/workspaces/[workspaceId]/agents/[agentId]/learning
 * Returns STRICTLY this agent's own personal internet-learned knowledge documents,
 * its specialized curriculum, and its personal human evaluation memory.
 */
export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:learning:get");
    const { workspaceId, agentId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "agents:read");

    const db = getDb();
    const [[agent], [brand]] = await Promise.all([
      db
        .select()
        .from(aiAgents)
        .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)))
        .limit(1),
      db
        .select({ name: brands.name, industry: brands.industry })
        .from(brands)
        .where(eq(brands.workspaceId, workspaceId))
        .limit(1),
    ]);
    if (!agent) {
      throw new NotFoundError("Không tìm thấy AI Agent trong workspace này.");
    }

    const curriculum = buildAgentLearningPlan({
      agentSlug: agent.slug,
      agentRole: agent.role,
      industry: brand?.industry || "",
    });

    const [personalDocs, evalRows] = await Promise.all([
      db
        .select({
          id: knowledgeDocuments.id,
          title: knowledgeDocuments.title,
          sourceType: knowledgeDocuments.sourceType,
          scope: knowledgeDocuments.scope,
          targetDepartment: knowledgeDocuments.targetDepartment,
          targetAgentId: knowledgeDocuments.targetAgentId,
          trustTier: knowledgeDocuments.trustTier,
          confidenceScore: knowledgeDocuments.confidenceScore,
          tags: knowledgeDocuments.tags,
          content: knowledgeDocuments.content,
          updatedAt: knowledgeDocuments.updatedAt,
          expiresAt: knowledgeDocuments.expiresAt,
        })
        .from(knowledgeDocuments)
        .where(
          and(
            eq(knowledgeDocuments.workspaceId, workspaceId),
            eq(knowledgeDocuments.status, "active"),
            eq(knowledgeDocuments.targetAgentId, agent.id),
          ),
        )
        .orderBy(desc(knowledgeDocuments.updatedAt))
        .limit(15),
      db
        .select({
          id: agentEvaluations.id,
          score: agentEvaluations.score,
          verdict: agentEvaluations.verdict,
          feedback: agentEvaluations.feedback,
          createdAt: agentEvaluations.createdAt,
        })
        .from(agentEvaluations)
        .innerJoin(
          agentExecutions,
          eq(agentEvaluations.executionId, agentExecutions.id),
        )
        .where(
          and(
            eq(agentEvaluations.workspaceId, workspaceId),
            eq(agentExecutions.agentId, agent.id),
          ),
        )
        .orderBy(desc(agentEvaluations.createdAt))
        .limit(10),
    ]);

    const webLearnedDocs = personalDocs.map((d) => ({
      id: d.id,
      title: d.title,
      isPersonal: true,
      department: d.targetDepartment,
      trustTier: d.trustTier,
      confidenceScore: d.confidenceScore,
      tags: d.tags,
      excerpt: d.content.slice(0, 420),
      fullContent: d.content.slice(0, 3500),
      updatedAt: d.updatedAt.toISOString(),
      expiresAt: d.expiresAt ? d.expiresAt.toISOString() : null,
    }));

    return apiSuccess(
      {
        curriculum,
        webLearnedDocs,
        evaluations: evalRows.map((e) => ({
          id: e.id,
          score: e.score,
          verdict: e.verdict,
          feedback: e.feedback,
          createdAt: e.createdAt.toISOString(),
        })),
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}

/**
 * POST /api/v1/workspaces/[workspaceId]/agents/[agentId]/learning
 * Triggers an immediate, safe Internet knowledge learning session dedicated exclusively
 * to this specific AI Agent's specialty and mission.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:learning:trigger");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, agentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const rawBody = await request.json().catch(() => ({}));
    const parsed = triggerLearnSchema.parse(rawBody);

    const db = getDb();
    const [[agent], [brand]] = await Promise.all([
      db
        .select()
        .from(aiAgents)
        .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)))
        .limit(1),
      db
        .select({ name: brands.name, industry: brands.industry })
        .from(brands)
        .where(eq(brands.workspaceId, workspaceId))
        .limit(1),
    ]);

    if (!agent) {
      throw new NotFoundError("Không tìm thấy AI Agent trong workspace này.");
    }

    const curriculum = buildAgentLearningPlan({
      agentSlug: agent.slug,
      agentRole: agent.role,
      industry: brand?.industry || "",
    });

    const query =
      parsed.topic && parsed.topic.length >= 3
        ? parsed.topic
        : curriculum.recommendedQuery;

    const digest = await fetchWebKnowledgeDigest({ query, maxItems: 6 });

    if (digest.items.length === 0) {
      return apiSuccess(
        {
          query,
          specialtyLabel: curriculum.specialtyLabel,
          articlesCount: 0,
          action: "skipped" as const,
          documentTitle: `[${agent.name}] ${query.slice(0, 90)}`,
        },
        correlationId,
      );
    }

    const enrichedContent = [
      `# Tri thức chuyên môn tự học — ${agent.name}`,
      `- Lĩnh vực chuyên sâu: ${curriculum.specialtyLabel}`,
      `- Mục tiêu nâng cấp công việc: ${curriculum.upgradeGoal}`,
      "",
      digest.documentContent,
    ].join("\n");

    const kbService = new KnowledgeService();
    const webKb = await kbService.ensureNamedKnowledgeBase(workspaceId, {
      slug: "web-intelligence",
      name: "Tri thức Internet Hàng ngày (Web Intelligence)",
      category: "market",
      description:
        "Kiến thức cập nhật hàng ngày từ Internet theo chuyên môn riêng của từng AI Agent (TTL 14 ngày & lọc prompt injection).",
    });

    const upsertRes = await kbService.upsertKnowledgeDocument(
      access.actor,
      workspaceId,
      {
        knowledgeBaseId: webKb.id,
        title: `[${agent.name}] ${query.slice(0, 90)}`,
        sourceType: "web_learning",
        content: enrichedContent,
        tags: ["daily-web-learning", "agent-specialty", agent.slug],
        scope: "agent",
        targetDepartment: agent.department,
        targetAgentId: agent.id,
        trustTier: "web_unverified",
        confidenceScore: digest.confidenceScore,
        sourceKey: `agent-web:${agent.slug}:${digest.sourceKey}`,
        expiresAt: digest.expiresAt,
      },
      correlationId,
    );

    await recordAuditLog({
      workspaceId,
      actorType: access.actor.type,
      actorId:
        access.actor.type === "user"
          ? access.actor.userId
          : access.actor.serviceAccountId,
      action: "agent.web_learning_completed",
      resourceType: "ai_agent",
      resourceId: agent.id,
      correlationId,
      ipAddress: access.actor.ipAddress,
      metadata: {
        agentSlug: agent.slug,
        specialty: curriculum.specialtyLabel,
        query,
        articlesCount: digest.items.length,
        action: upsertRes.action,
      },
    });

    return apiSuccess(
      {
        query,
        specialtyLabel: curriculum.specialtyLabel,
        articlesCount: digest.items.length,
        action: upsertRes.action,
        documentTitle: `[${agent.name}] ${query.slice(0, 90)}`,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
