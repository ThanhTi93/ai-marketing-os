import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import {
  executeDirectorCommandPipeline,
  type WebsiteCommandSources,
} from "@/modules/agents/command-runner";
import { AgentRepository } from "@/modules/agents/repository";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

const commandSchema = z.object({
  command: z
    .string()
    .trim()
    .min(5, "Lệnh giao cho Giám đốc cần tối thiểu 5 ký tự.")
    .max(500),
  targetChannel: z
    .enum(["auto", "facebook", "tiktok", "website"])
    .default("auto"),
  targetCollection: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]+$/i, "Tên bảng Website chỉ gồm chữ, số và dấu gạch dưới.")
    .max(64)
    .optional(),
  executionMode: z
    .enum(["ideas_only", "auto_draft"])
    .default("ideas_only"),
  offeringId: z.string().trim().min(1).max(120).optional(),
  maxSpecialists: z.number().int().min(1).max(4).default(3),
});

/**
 * GET /api/v1/workspaces/[workspaceId]/agents/command
 * Returns the latest paused (sleeping) Director Command run if any,
 * so the user can resume right from the paused step after waking the AI.
 */
export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(request, workspaceId, "agents:read");
    const repo = new AgentRepository();
    const resumeRunId = new URL(request.url).searchParams.get("resumeRunId");
    if (resumeRunId) {
      enforceRateLimit(request, apiRateLimiter, "agents:command-readiness");
      const run = await repo.findCommandRunById(workspaceId, resumeRunId);
      const agent = run?.status === "paused_sleeping" && run.pausedAgentSlug &&
        access.actor.type === "user" && run.createdByUserId === access.actor.userId
        ? await repo.findAgentBySlug(workspaceId, run.pausedAgentSlug)
        : null;
      return apiSuccess({
        readyVersion: agent?.status === "active" ? agent.updatedAt.toISOString() : null,
      }, correlationId);
    }
    const [pausedRun, recentRows] = await Promise.all([
      repo.findLatestPausedCommandRun(workspaceId),
      repo.findRecentCommandRuns(workspaceId, 5),
    ]);

    const formatRecent = (row: (typeof recentRows)[number]) => {
      const state = row.checkpointState as {
        plan?: Array<{ slug: string; taskPrompt: string }>;
        director?: unknown;
        delegations?: unknown[];
        savedArtifacts?: unknown[];
        websiteSources?: WebsiteCommandSources;
        executiveSynthesis?: string;
      };
      return {
        runId: row.id,
        status: row.status,
        command: row.command,
        targetChannel: row.targetChannel,
        websiteSources: state.websiteSources,
        executiveSynthesis: state.executiveSynthesis ?? "",
        director: state.director ?? null,
        delegations: Array.isArray(state.delegations) ? state.delegations : [],
        savedArtifacts: Array.isArray(state.savedArtifacts)
          ? state.savedArtifacts
          : [],
        updatedAt: row.updatedAt.toISOString(),
      };
    };

    const recentRuns = recentRows
      .filter((r) => Boolean((r.checkpointState as { director?: unknown })?.director))
      .map(formatRecent);

    if (!pausedRun) {
      return apiSuccess({ pausedRun: null, recentRuns }, correlationId);
    }
    const state = pausedRun.checkpointState as {
      plan?: Array<{ slug: string; taskPrompt: string }>;
      director?: unknown;
      delegations?: unknown[];
      savedArtifacts?: unknown[];
      websiteSources?: WebsiteCommandSources;
    };
    const totalSteps = Math.max(
      1,
      (Array.isArray(state.plan) ? state.plan.length : 0) + 1,
    );
    return apiSuccess(
      {
        pausedRun: {
          runId: pausedRun.id,
          status: pausedRun.status,
          command: pausedRun.command,
          targetChannel: pausedRun.targetChannel,
          websiteSources: state.websiteSources,
          pausedStep: {
            stepIndex: pausedRun.currentStepIndex,
            totalSteps,
            agentSlug: pausedRun.pausedAgentSlug ?? "marketing-director",
            agentName: pausedRun.pausedAgentName ?? "AI Agent",
            reason: pausedRun.pausedReason ?? "AI đang ở chế độ ngủ.",
          },
          director: state.director ?? null,
          delegations: Array.isArray(state.delegations) ? state.delegations : [],
          savedArtifacts: Array.isArray(state.savedArtifacts)
            ? state.savedArtifacts
            : [],
          updatedAt: pausedRun.updatedAt.toISOString(),
        },
        recentRuns,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}

/**
 * POST /api/v1/workspaces/[workspaceId]/agents/command
 * Dynamic Multi-Agent Delegation with Pause & Resume Checkpoints.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:command");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const rawBody = await request.json();
    const parsed = commandSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Lệnh giao việc không hợp lệ.",
      );
    }

    const result = await executeDirectorCommandPipeline({
      workspaceId,
      actor: access.actor,
      actorPermissions: access.permissions,
      correlationId,
      input: parsed.data,
    });

    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
