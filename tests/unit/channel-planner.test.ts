import { describe, expect, it } from "vitest";
import { resolveChannelPublicUrl } from "@/modules/integrations/channel-planner";
import { analyzeChannelPlanSchema } from "@/modules/integrations/schemas";

describe("Channel AI Analyzer & Growth Planner", () => {
  it("resolves public URLs accurately for Website, Facebook Page, and TikTok integrations", () => {
    expect(
      resolveChannelPublicUrl({
        platform: "website_cms",
        accountIdentifier: "www.daykemit.edu.vn",
        endpointUrl: "https://www.daykemit.edu.vn/wp-json/wp/v2/posts",
      }),
    ).toEqual({
      url: "https://www.daykemit.edu.vn",
      sourceType: "website",
    });

    expect(
      resolveChannelPublicUrl({
        platform: "facebook",
        accountIdentifier: "daykemit",
        endpointUrl: null,
      }),
    ).toEqual({
      url: "https://www.facebook.com/daykemit",
      sourceType: "facebook",
    });

    expect(
      resolveChannelPublicUrl({
        platform: "tiktok",
        accountIdentifier: "daykemit_official",
        endpointUrl: null,
      }),
    ).toEqual({
      url: "https://www.tiktok.com/@daykemit_official",
      sourceType: "tiktok",
    });

    expect(
      resolveChannelPublicUrl({
        platform: "facebook",
        accountIdentifier: "109283746501",
        endpointUrl: null,
        metadata: { publicUrl: "https://www.facebook.com/daykemit.edu.vn" },
      }),
    ).toEqual({
      url: "https://www.facebook.com/daykemit.edu.vn",
      sourceType: "facebook",
    });
  });

  it("validates analyzeChannelPlanSchema defaults cleanly", () => {
    const parsed = analyzeChannelPlanSchema.parse({});
    expect(parsed.generateIdeas).toBe(true);
    expect(parsed.createExperiments).toBe(true);
    expect(parsed.saveToKnowledgeBase).toBe(true);
  });
});
