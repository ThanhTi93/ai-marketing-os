import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { getDb } from "@/database";
import { aiAgents } from "@/database/schema";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

const bulkProviderSchema = z.object({
  modelProvider: z.enum(["gemini", "openai", "anthropic", "mock"]),
  modelName: z.string().trim().min(2).max(120).optional(),
  assignments: z
    .array(
      z.object({
        slug: z.string().trim().min(1).max(80),
        modelName: z.string().trim().min(2).max(120),
      }),
    )
    .optional(),
});

/**
 * POST /api/v1/workspaces/[workspaceId]/agents/bulk-provider
 * Switches all AI agents in the workspace to a uniform model OR per-agent optimal models.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:bulk-provider");
    assertSameOriginForCookieAuth(request);

    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng mới có thể cập nhật hàng loạt AI Agents.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = bulkProviderSchema.parse(body);

    const db = getDb();
    let updatedCount = 0;

    if (parsed.assignments && parsed.assignments.length > 0) {
      for (const item of parsed.assignments) {
        const res = await db
          .update(aiAgents)
          .set({
            modelProvider: parsed.modelProvider,
            modelName: item.modelName,
            status: "active",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(aiAgents.workspaceId, workspaceId),
              eq(aiAgents.slug, item.slug),
            ),
          )
          .returning({ id: aiAgents.id });
        updatedCount += res.length;
      }
    } else {
      const updated = await db
        .update(aiAgents)
        .set({
          modelProvider: parsed.modelProvider,
          modelName: parsed.modelName ?? "gemini-flash-latest",
          status: "active",
          updatedAt: new Date(),
        })
        .where(eq(aiAgents.workspaceId, workspaceId))
        .returning({ id: aiAgents.id });
      updatedCount = updated.length;
    }

    await recordAuditLog({
      workspaceId,
      actorType: "user",
      actorId: access.actor.userId,
      action: "agents.bulk_provider_updated",
      resourceType: "ai_agent",
      correlationId,
      ipAddress: access.actor.ipAddress,
      metadata: {
        modelProvider: parsed.modelProvider,
        modelName: parsed.modelName ?? "per-agent-optimal",
        updatedCount,
      },
    });

    return apiSuccess(
      {
        updatedCount,
        modelProvider: parsed.modelProvider,
        modelName: parsed.modelName ?? "per-agent-optimal",
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
