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
import { executeWithIdempotency } from "@/core/security/idempotency";
import { apiRateLimiter } from "@/core/security/rate-limit";
import {
  createLeadSchema,
  LEAD_STAGES,
  QUALIFICATION_TIERS,
  type LeadStage,
  type QualificationTier,
} from "@/modules/crm/schemas";
import { CrmService } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:leads:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "leads:read");

    const url = new URL(request.url);
    const stageParam = url.searchParams.get("stage");
    const tierParam = url.searchParams.get("tier");
    const handoffParam = url.searchParams.get("handoffOnly");
    const search = url.searchParams.get("search") ?? undefined;

    const stage =
      stageParam && (LEAD_STAGES as readonly string[]).includes(stageParam)
        ? (stageParam as LeadStage)
        : undefined;
    const tier =
      tierParam && (QUALIFICATION_TIERS as readonly string[]).includes(tierParam)
        ? (tierParam as QualificationTier)
        : undefined;

    const service = new CrmService();
    const data = await service.listLeads(workspaceId, {
      stage,
      tier,
      handoffOnly: handoffParam === "true",
      search,
    });
    return apiSuccess(data, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:leads:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = createLeadSchema.parse(body);

    return await executeWithIdempotency({
      request,
      workspaceId,
      routePath: "/api/v1/workspaces/[workspaceId]/leads",
      requestPayload: parsed,
      correlationId,
      execute: async () => {
        const service = new CrmService();
        const result = await service.createLead({
          actor: access.actor,
          workspaceId,
          input: parsed,
          correlationId,
        });
        return {
          status: 201,
          body: {
            success: true,
            data: result,
            meta: {
              correlationId,
              timestamp: new Date().toISOString(),
            },
          },
        };
      },
    });
  } catch (error) {
    return apiError(error, correlationId);
  }
}
