import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  buildFallbackSeoSuggestions,
  parseSeoSuggestionsJson,
} from "@/modules/agents/seo-command-suggestions";

describe("SEO command suggestions (GSC + Internet)", () => {
  it("parses fenced JSON suggestions returned by Google Search Grounding", () => {
    const raw = [
      "Dưới đây là 2 gợi ý SEO ưu tiên:",
      "```json",
      JSON.stringify({
        summary: "Phát hiện 2 từ khóa Quick-Win đang đứng top 6-9 trên GSC.",
        suggestions: [
          {
            label: "Đẩy Top 3 từ khóa khóa học Python 1 kèm 1",
            command: "Viết bài SEO chuyên sâu cho từ khóa khóa học Python 1 kèm 1 Đà Nẵng.",
            targetCollection: "blog_posts",
            impact: "high",
            reason: "Đứng vị trí 6.4 trên GSC với 540 lượt hiển thị.",
          },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseSeoSuggestionsJson(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.suggestions).toHaveLength(1);
    expect(parsed?.suggestions[0]?.targetCollection).toBe("blog_posts");
  });

  it("builds deterministic GSC Quick-Win and Internet trend suggestions across non-blog websites", () => {
    const res = buildFallbackSeoSuggestions({
      brandName: "Vam3D",
      industry: "Hoạt hình 3D",
      collectionNames: ["movies", "characters", "ai_galleries"],
      quickWins: [
        { query: "nhân vật thế giới hoàn mỹ", position: 7.2, impressions: 820 },
      ],
      topQueries: [
        { query: "phim hoạt hình 3d trung quốc", clicks: 120, impressions: 3200 },
      ],
      webTitles: ["Top bộ hoạt hình 3D Trung Quốc hot nhất tháng 12"],
    });

    expect(res.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(res.suggestions[0]?.command).toContain("nhân vật thế giới hoàn mỹ");
    expect(res.suggestions[0]?.targetCollection).toBe("movies");
  });
});
