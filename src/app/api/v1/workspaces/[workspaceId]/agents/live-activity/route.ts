import { and, desc, eq, inArray } from "drizzle-orm";
import {
  getWorkspaceLiveActivities,
  getWorkspaceLiveHandoffs,
} from "@/core/agent-engine/live-telemetry";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import {
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { getDb } from "@/database";
import {
  agentExecutions,
  agentExecutionSteps,
  aiAgents,
  workflowRuns,
} from "@/database/schema";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

const STEP_TO_AGENT_SLUGS: Record<string, string[]> = {
  refresh_website: ["website-manager"],
  web_learning: ["trend-hunter"],
  market_research: ["market-researcher"],
  generate_ideas: ["idea-generator"],
  content_and_qa: ["content-writer", "quality-assurance"],
  growth_report: ["growth-optimizer"],
};

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:live-activity");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "agents:read");

    const db = getDb();

    const [latestRuns, recentExecRows] = await Promise.all([
      db
        .select({
          id: workflowRuns.id,
          workflowSlug: workflowRuns.workflowSlug,
          triggerSource: workflowRuns.triggerSource,
          status: workflowRuns.status,
          currentStep: workflowRuns.currentStep,
          stepLogs: workflowRuns.stepLogs,
          summary: workflowRuns.summary,
          errorMessage: workflowRuns.errorMessage,
          startedAt: workflowRuns.startedAt,
          completedAt: workflowRuns.completedAt,
        })
        .from(workflowRuns)
        .where(eq(workflowRuns.workspaceId, workspaceId))
        .orderBy(desc(workflowRuns.startedAt))
        .limit(3),
      db
        .select({
          id: agentExecutions.id,
          agentId: agentExecutions.agentId,
          agentName: aiAgents.name,
          agentSlug: aiAgents.slug,
          department: aiAgents.department,
          status: agentExecutions.status,
          modelProvider: agentExecutions.provider,
          modelName: agentExecutions.modelName,
          decisionSummary: agentExecutions.decisionSummary,
          errorMessage: agentExecutions.errorMessage,
          totalTokens: agentExecutions.totalTokens,
          durationMs: agentExecutions.durationMs,
          startedAt: agentExecutions.startedAt,
          completedAt: agentExecutions.completedAt,
        })
        .from(agentExecutions)
        .innerJoin(aiAgents, eq(agentExecutions.agentId, aiAgents.id))
        .where(eq(agentExecutions.workspaceId, workspaceId))
        .orderBy(desc(agentExecutions.startedAt))
        .limit(12),
    ]);

    const execIds = recentExecRows.map((r) => r.id);
    const stepRows =
      execIds.length > 0
        ? await db
            .select({
              executionId: agentExecutionSteps.executionId,
              stepType: agentExecutionSteps.stepType,
              toolName: agentExecutionSteps.toolName,
              status: agentExecutionSteps.status,
              summary: agentExecutionSteps.summary,
              durationMs: agentExecutionSteps.durationMs,
            })
            .from(agentExecutionSteps)
            .where(inArray(agentExecutionSteps.executionId, execIds))
        : [];

    const stepsByExecId = new Map<
      string,
      Array<{
        stepType: string;
        toolName: string | null;
        status: string;
        summary: string;
        durationMs: number;
      }>
    >();
    for (const s of stepRows) {
      const list = stepsByExecId.get(s.executionId) ?? [];
      list.push({
        stepType: s.stepType,
        toolName: s.toolName,
        status: s.status,
        summary: s.summary,
        durationMs: s.durationMs,
      });
      stepsByExecId.set(s.executionId, list);
    }

    const STALE_WORKFLOW_MS = 3 * 60 * 1000; // 3 minutes without completion/telemetry = orphaned after server restart
    const liveTelemetryList = getWorkspaceLiveActivities(workspaceId);
    const hasInProcessRunningAgent = liveTelemetryList.some(
      (item) => item.phase !== "completed" && item.phase !== "failed",
    );

    let activeWorkflowRun =
      latestRuns.find((r) => r.status === "running") ?? latestRuns[0] ?? null;

    // Auto-recover orphaned 'running' workflow runs left behind when the dev server restarts mid-cycle
    if (
      activeWorkflowRun &&
      activeWorkflowRun.status === "running" &&
      !hasInProcessRunningAgent
    ) {
      const lastStepTs =
        activeWorkflowRun.stepLogs.length > 0
          ? new Date(
              activeWorkflowRun.stepLogs[activeWorkflowRun.stepLogs.length - 1]
                ?.completedAt ??
                activeWorkflowRun.stepLogs[
                  activeWorkflowRun.stepLogs.length - 1
                ]?.startedAt ??
                activeWorkflowRun.startedAt,
            ).getTime()
          : activeWorkflowRun.startedAt.getTime();

      if (Date.now() - lastStepTs > STALE_WORKFLOW_MS) {
        await db
          .update(workflowRuns)
          .set({
            status: "failed",
            errorMessage:
              "Chu kỳ bị gián đoạn (máy chủ vừa khởi động lại trong lúc chạy). Bạn có thể bấm chạy lại Auto-Pilot.",
            completedAt: new Date(),
          })
          .where(
            and(
              eq(workflowRuns.workspaceId, workspaceId),
              eq(workflowRuns.id, activeWorkflowRun.id),
              eq(workflowRuns.status, "running"),
            ),
          );
        activeWorkflowRun = {
          ...activeWorkflowRun,
          status: "failed",
          errorMessage:
            "Chu kỳ bị gián đoạn (máy chủ vừa khởi động lại trong lúc chạy). Bạn có thể bấm chạy lại Auto-Pilot.",
          completedAt: new Date(),
        };
      }
    }

    const liveAgentsBySlug: Record<
      string,
      {
        phase: string;
        statusText: string;
        activeTool: string | null;
        progressPct: number;
        startedAtMs: number;
        updatedAtMs: number;
      }
    > = {};

    const activeAgentSlugs = new Set<string>();
    for (const item of liveTelemetryList) {
      liveAgentsBySlug[item.agentSlug] = {
        phase: item.phase,
        statusText: item.statusText,
        activeTool: item.activeTool,
        progressPct: item.progressPct,
        startedAtMs: item.startedAtMs,
        updatedAtMs: item.updatedAtMs,
      };
      if (item.phase !== "completed" && item.phase !== "failed") {
        activeAgentSlugs.add(item.agentSlug);
      }
    }

    for (const ex of recentExecRows) {
      if (ex.status === "running") {
        activeAgentSlugs.add(ex.agentSlug);
      }
    }
    if (activeWorkflowRun && activeWorkflowRun.status === "running") {
      const mapped = STEP_TO_AGENT_SLUGS[activeWorkflowRun.currentStep] ?? [];
      for (const slug of mapped) {
        activeAgentSlugs.add(slug);
        if (!liveAgentsBySlug[slug]) {
          liveAgentsBySlug[slug] = {
            phase: "thinking",
            statusText: `Đang thực thi bước ${activeWorkflowRun.currentStep}...`,
            activeTool: null,
            progressPct: 45,
            startedAtMs: activeWorkflowRun.startedAt.getTime(),
            updatedAtMs: Date.now(),
          };
        }
      }
    }

    const recentExecutions = recentExecRows.map((ex) => {
      const steps = stepsByExecId.get(ex.id) ?? [];
      const toolsUsed = Array.from(
        new Set(
          steps
            .filter((s) => s.stepType === "tool_call" && s.toolName)
            .map((s) => s.toolName as string),
        ),
      );
      return {
        id: ex.id,
        agentId: ex.agentId,
        agentName: ex.agentName,
        agentSlug: ex.agentSlug,
        department: ex.department,
        status: ex.status,
        modelProvider: ex.modelProvider,
        modelName: ex.modelName,
        decisionSummary: ex.decisionSummary,
        errorMessage: ex.errorMessage,
        totalTokens: ex.totalTokens,
        durationMs: ex.durationMs,
        toolsUsed,
        stepCount: steps.length,
        startedAt: ex.startedAt.toISOString(),
        completedAt: ex.completedAt ? ex.completedAt.toISOString() : null,
      };
    });

    return apiSuccess(
      {
        isRunning:
          activeWorkflowRun?.status === "running" ||
          activeAgentSlugs.size > 0,
        activeAgentSlugs: Array.from(activeAgentSlugs),
        liveAgentsBySlug,
        handoffs: getWorkspaceLiveHandoffs(workspaceId),
        activeWorkflowRun: activeWorkflowRun
          ? {
              ...activeWorkflowRun,
              startedAt: activeWorkflowRun.startedAt.toISOString(),
              completedAt: activeWorkflowRun.completedAt
                ? activeWorkflowRun.completedAt.toISOString()
                : null,
            }
          : null,
        recentExecutions,
        polledAt: new Date().toISOString(),
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
