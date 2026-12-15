import { describe, expect, it } from "vitest";
import { DEFAULT_18_MARKETING_AGENTS } from "@/config/default-agents";
import { buildAgentLearningPlan } from "@/modules/knowledge/agent-curriculum";

describe("Per-Agent Specialized Internet Learning Curriculum", () => {
  it("gives all 18 default AI agents distinct specialty labels and distinct daily queries", () => {
    const fixedDate = new Date("2026-11-30T08:00:00Z");
    const specialties = new Set<string>();
    const queries = new Set<string>();

    for (const agent of DEFAULT_18_MARKETING_AGENTS) {
      const plan = buildAgentLearningPlan({
        agentSlug: agent.slug,
        agentRole: agent.role,
        industry: "Đào tạo lập trình IT 1 kèm 1",
        now: fixedDate,
      });
      expect(plan.specialtyLabel.length).toBeGreaterThan(5);
      expect(plan.upgradeGoal.length).toBeGreaterThan(10);
      expect(plan.recommendedQuery.length).toBeGreaterThan(10);
      expect(plan.suggestedTopics.length).toBe(3);

      specialties.add(plan.specialtyLabel);
      queries.add(plan.recommendedQuery);
    }

    // All 18 agents must have 18 completely distinct specialty labels and 18 distinct queries
    expect(specialties.size).toBe(DEFAULT_18_MARKETING_AGENTS.length);
    expect(queries.size).toBe(DEFAULT_18_MARKETING_AGENTS.length);
  });

  it("rotates an agent's recommended query across different days", () => {
    const day1 = buildAgentLearningPlan({
      agentSlug: "facebook-manager",
      agentRole: "Quản lý Fanpage Facebook",
      industry: "Đào tạo IT",
      now: new Date("2026-11-30T08:00:00Z"),
    });
    const day2 = buildAgentLearningPlan({
      agentSlug: "facebook-manager",
      agentRole: "Quản lý Fanpage Facebook",
      industry: "Đào tạo IT",
      now: new Date("2026-12-01T08:00:00Z"),
    });

    expect(day1.recommendedQuery).not.toBe(day2.recommendedQuery);
  });
});
