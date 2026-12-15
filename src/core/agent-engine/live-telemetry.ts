import "server-only";
import crypto from "crypto";

export interface LiveAgentActivity {
  workspaceId: string;
  agentId: string;
  agentSlug: string;
  agentName: string;
  phase:
    | "starting"
    | "loading_context"
    | "thinking"
    | "calling_tool"
    | "validating"
    | "completed"
    | "failed";
  statusText: string;
  activeTool: string | null;
  progressPct: number;
  startedAtMs: number;
  updatedAtMs: number;
}

export interface LiveHandoffEvent {
  id: string;
  workspaceId: string;
  fromSlug: string;
  fromName: string;
  toSlug: string;
  toName: string;
  type: "handoff" | "meeting" | "debate" | "approve" | "revise";
  message: string;
  createdAtMs: number;
}

/**
 * Process-local real-time telemetry maps stored on `globalThis` so all Next.js App Router
 * route bundles (`/daily-cycle`, `/execute`, `/meeting`, `/live-activity`) share the exact same state.
 */
const globalForTelemetry = globalThis as typeof globalThis & {
  __amosLiveAgentMap?: Map<string, LiveAgentActivity>;
  __amosLiveHandoffMap?: Map<string, LiveHandoffEvent[]>;
};

const liveMap: Map<string, LiveAgentActivity> =
  globalForTelemetry.__amosLiveAgentMap ??
  (globalForTelemetry.__amosLiveAgentMap = new Map<string, LiveAgentActivity>());

const handoffMap: Map<string, LiveHandoffEvent[]> =
  globalForTelemetry.__amosLiveHandoffMap ??
  (globalForTelemetry.__amosLiveHandoffMap = new Map<
    string,
    LiveHandoffEvent[]
  >());

const STALE_RUNNING_MS = 180_000;
const FINISHED_RETENTION_MS = 12_000;
const MAX_HANDOFFS_PER_WORKSPACE = 25;

function keyOf(workspaceId: string, agentSlug: string): string {
  return `${workspaceId}:${agentSlug}`;
}

export function reportAgentLiveActivity(
  update: Omit<LiveAgentActivity, "updatedAtMs">,
): void {
  liveMap.set(keyOf(update.workspaceId, update.agentSlug), {
    ...update,
    updatedAtMs: Date.now(),
  });
}

export function clearAgentLiveActivity(
  workspaceId: string,
  agentSlug: string,
): void {
  liveMap.delete(keyOf(workspaceId, agentSlug));
}

export function getWorkspaceLiveActivities(
  workspaceId: string,
): LiveAgentActivity[] {
  const now = Date.now();
  const result: LiveAgentActivity[] = [];

  for (const [key, entry] of liveMap.entries()) {
    const isFinished =
      entry.phase === "completed" || entry.phase === "failed";
    const age = now - entry.updatedAtMs;

    if (
      (isFinished && age > FINISHED_RETENTION_MS) ||
      (!isFinished && age > STALE_RUNNING_MS)
    ) {
      liveMap.delete(key);
      continue;
    }

    if (entry.workspaceId === workspaceId) {
      result.push(entry);
    }
  }

  return result;
}

export function reportAgentHandoff(
  event: Omit<LiveHandoffEvent, "id" | "createdAtMs">,
): LiveHandoffEvent {
  const full: LiveHandoffEvent = {
    ...event,
    id: crypto.randomUUID(),
    createdAtMs: Date.now(),
  };
  const list = handoffMap.get(event.workspaceId) ?? [];
  list.push(full);
  if (list.length > MAX_HANDOFFS_PER_WORKSPACE) {
    list.splice(0, list.length - MAX_HANDOFFS_PER_WORKSPACE);
  }
  handoffMap.set(event.workspaceId, list);
  return full;
}

export function getWorkspaceLiveHandoffs(
  workspaceId: string,
): LiveHandoffEvent[] {
  return [...(handoffMap.get(workspaceId) ?? [])];
}
