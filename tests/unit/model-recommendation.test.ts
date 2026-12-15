import { describe, expect, it } from "vitest";
import {
  getAgentSpecialtyMeta,
  rankModelsForAgentRole,
} from "@/modules/agents/model-recommendation";

const SAMPLE_GEMINI_MODELS = [
  { id: "gemma-3-27b-it", usedToday: 0, dailyLimit: 500 },
  { id: "gemini-2.0-flash", usedToday: 0, dailyLimit: 20 },
  { id: "gemini-2.5-flash-lite", usedToday: 2, dailyLimit: 500 },
  { id: "gemini-2.5-flash", usedToday: 3, dailyLimit: 20 },
  { id: "gemini-2.5-pro", usedToday: 1, dailyLimit: 20 },
  { id: "gemini-3-flash-preview", usedToday: 0, dailyLimit: 20 },
  { id: "gemini-3.1-flash-lite-preview", usedToday: 0, dailyLimit: 500 },
];

describe("Role-based AI model recommendation engine", () => {
  it("prioritizes Pro -> Flash for Strategy & QA roles (marketing-director, quality-assurance)", () => {
    expect(getAgentSpecialtyMeta("marketing-director").profile).toBe(
      "strategy_qa",
    );
    const ranked = rankModelsForAgentRole({
      agentSlug: "marketing-director",
      provider: "gemini",
      models: SAMPLE_GEMINI_MODELS,
    });
    expect(ranked[0]?.id).toBe("gemini-2.5-pro");
    expect(ranked[1]?.id).toBe("gemini-2.5-flash");
    expect(ranked[ranked.length - 1]?.id).toBe("gemma-3-27b-it");
  });

  it("prioritizes Flash -> Pro for Editorial/SEO roles (website-manager, seo-specialist, content-writer)", () => {
    expect(getAgentSpecialtyMeta("website-manager").profile).toBe(
      "editorial_seo",
    );
    const ranked = rankModelsForAgentRole({
      agentSlug: "website-manager",
      provider: "gemini",
      models: SAMPLE_GEMINI_MODELS,
    });
    expect(ranked[0]?.id).toBe("gemini-2.5-flash");
    expect(ranked[1]?.id).toBe("gemini-3-flash-preview");
    expect(ranked[2]?.id).toBe("gemini-2.5-pro");
  });

  it("prioritizes Flash -> Pro for Idea Generator & Editorial/SEO roles (avoids flash-lite for factual ideation)", () => {
    expect(getAgentSpecialtyMeta("idea-generator").profile).toBe(
      "editorial_seo",
    );
    expect(getAgentSpecialtyMeta("market-researcher").profile).toBe(
      "strategy_qa",
    );
    const ideaRanked = rankModelsForAgentRole({
      agentSlug: "idea-generator",
      provider: "gemini",
      models: SAMPLE_GEMINI_MODELS,
    });
    expect(ideaRanked[0]?.id).toBe("gemini-2.5-flash");
    expect(ideaRanked[1]?.id).toBe("gemini-3-flash-preview");
    expect(ideaRanked[2]?.id).toBe("gemini-2.5-pro");
  });

  it("prioritizes Flash -> modern Flash-Lite for Creative/Visual roles (visual-designer, thumbnail-designer)", () => {
    expect(getAgentSpecialtyMeta("visual-designer").profile).toBe(
      "creative_ideation",
    );
    const ranked = rankModelsForAgentRole({
      agentSlug: "visual-designer",
      provider: "gemini",
      models: SAMPLE_GEMINI_MODELS,
    });
    expect(ranked[0]?.id).toBe("gemini-2.5-flash");
    expect(ranked[1]?.id).toBe("gemini-3-flash-preview");
  });

  it("prioritizes high-quota Flash-Lite for high-volume CRM roles (sales-assistant, customer-care)", () => {
    expect(getAgentSpecialtyMeta("customer-care").profile).toBe(
      "high_volume_crm",
    );
    const ranked = rankModelsForAgentRole({
      agentSlug: "customer-care",
      provider: "gemini",
      models: SAMPLE_GEMINI_MODELS,
    });
    expect(ranked[0]?.id).toBe("gemini-3.1-flash-lite-preview");
    expect(ranked[1]?.id).toBe("gemini-2.5-flash-lite");
  });

  it("demotes exhausted models to the bottom and promotes the next best available model to #1", () => {
    const modelsWithExhaustedFlash = SAMPLE_GEMINI_MODELS.map((m) =>
      m.id === "gemini-2.5-flash" ? { ...m, usedToday: 20, dailyLimit: 20 } : m,
    );
    const ranked = rankModelsForAgentRole({
      agentSlug: "website-manager",
      provider: "gemini",
      models: modelsWithExhaustedFlash,
    });
    expect(ranked[0]?.id).toBe("gemini-3-flash-preview");
    expect(ranked[1]?.id).toBe("gemini-2.5-pro");
    expect(ranked[ranked.length - 1]?.id).toBe("gemini-2.5-flash");
  });
});
