import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { executeAgentSchema } from "@/modules/agents/schemas";
import { AgentService } from "@/modules/agents/service";
import { KnowledgeRepository } from "@/modules/knowledge/repository";
import { KnowledgeService } from "@/modules/knowledge/service";
import { WorkspaceRepository } from "@/modules/workspaces/repository";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; agentId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:execute");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, agentId } = await context.params;

    // Supports both authenticated human users and n8n Service Accounts with 'agents:execute'
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const body = await parseJsonBody(request);
    const parsed = executeAgentSchema.parse(body);

    const wsRepo = new WorkspaceRepository();
    const workspace = await wsRepo.findWorkspaceById(workspaceId);

    const knowledgeRepo = new KnowledgeRepository();
    const knowledgeService = new KnowledgeService(knowledgeRepo);
    const service = new AgentService(
      undefined,
      undefined,
      undefined,
      undefined,
      knowledgeRepo,
      knowledgeService,
    );
    const result = await service.executeAgent({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      workspaceName: workspace?.name,
      workspaceTimezone: workspace?.timezone,
      agentId,
      input: parsed,
      correlationId,
      externalSignal: request.signal,
    });

    return apiSuccess(result, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
