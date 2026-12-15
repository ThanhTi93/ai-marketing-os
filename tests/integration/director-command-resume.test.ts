import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeDirectorCommandPipeline } from "@/modules/agents/command-runner";

const mocks = vi.hoisted(() => ({
  findRun: vi.fn(),
  claimRun: vi.fn(),
  updateRun: vi.fn(),
  listAgents: vi.fn(),
  executeAgent: vi.fn(),
}));

vi.mock("@/database", () => ({ getDb: vi.fn(() => ({})) }));
vi.mock("@/modules/agents/repository", () => ({
  AgentRepository: class {
    findCommandRunById = mocks.findRun;
    claimPausedCommandRun = mocks.claimRun;
    updateCommandRun = mocks.updateRun;
  },
}));
vi.mock("@/modules/agents/service", () => ({
  AgentService: class {
    listAgents = mocks.listAgents;
    executeAgent = mocks.executeAgent;
  },
}));

const updatedAt = new Date("2026-12-09T00:00:00Z");
const director = { id: "director", slug: "marketing-director", status: "active" };
const writer = { id: "writer", slug: "content-writer", status: "active" };

function resume() {
  return executeDirectorCommandPipeline({
    workspaceId: "workspace",
    actor: {
      type: "user",
      userId: "user",
      email: "user@example.com",
      name: "Test User",
      ipAddress: "127.0.0.1",
    },
    actorPermissions: ["agents:execute"],
    correlationId: "resume-test",
    resumeRunId: "run",
  });
}

describe("Director Command resume", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listAgents.mockResolvedValue([director, writer]);
    mocks.claimRun.mockResolvedValue(true);
    mocks.updateRun.mockResolvedValue(undefined);
    mocks.findRun.mockResolvedValue({
      id: "run",
      command: "Viết bản nháp",
      targetChannel: "auto",
      currentStepIndex: 2,
      status: "paused_sleeping",
      pausedAgentSlug: writer.slug,
      maxSpecialists: 3,
      updatedAt,
      checkpointState: {
        plan: [
          { slug: "market-researcher", taskPrompt: "Nghiên cứu chủ đề" },
          { slug: writer.slug, taskPrompt: "Viết từ phần nghiên cứu" },
        ],
        intelligenceNotes: ["Thông tin bàn giao đã lưu"],
      },
    });
  });

  it("runs the paused step with saved context once the agent is active", async () => {
    const stop = new Error("Stop after observing the resumed call");
    mocks.executeAgent.mockRejectedValue(stop);

    await expect(resume()).rejects.toBe(stop);
    expect(mocks.claimRun).toHaveBeenCalledWith("workspace", "run", updatedAt);
    expect(mocks.executeAgent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      agentId: "writer",
      input: expect.objectContaining({
        input: expect.objectContaining({
          prompt: expect.stringContaining("Thông tin bàn giao đã lưu"),
        }),
      }),
    }));
  });

  it("leaves the checkpoint paused when the agent is still sleeping", async () => {
    mocks.listAgents.mockResolvedValue([director, { ...writer, status: "sleeping" }]);

    await expect(resume()).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.claimRun).not.toHaveBeenCalled();
    expect(mocks.executeAgent).not.toHaveBeenCalled();
  });

  it("does not run a step when another request already claimed the checkpoint", async () => {
    mocks.claimRun.mockResolvedValue(false);

    await expect(resume()).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.executeAgent).not.toHaveBeenCalled();
  });
});
