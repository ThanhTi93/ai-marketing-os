import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseFactCheckVerdicts } from "@/modules/integrations/cms-fact-checker";

describe("cms-fact-checker parseFactCheckVerdicts", () => {
  it("parses fenced JSON verdicts from Google Search Grounding responses", () => {
    const raw = [
      "Dưới đây là kết quả kiểm chứng qua Google Search:",
      "```json",
      JSON.stringify({
        verdicts: [
          {
            title: "Vương Thiền",
            verified: false,
            reason: "Vương Thiền trong Phàm Nhân Tu Tiên là nhân vật NAM, không phải nữ.",
          },
          {
            title: "Nam Cung Uyển",
            verified: true,
            reason: "Nhân vật nữ chính thức trong Phàm Nhân Tu Tiên.",
          },
        ],
      }),
      "```",
    ].join("\n");

    const verdicts = parseFactCheckVerdicts(raw);
    expect(verdicts).toHaveLength(2);
    expect(verdicts[0]?.title).toBe("Vương Thiền");
    expect(verdicts[0]?.verified).toBe(false);
    expect(verdicts[1]?.title).toBe("Nam Cung Uyển");
    expect(verdicts[1]?.verified).toBe(true);
  });

  it("returns empty array safely when response has no valid JSON", () => {
    expect(parseFactCheckVerdicts("Không có dữ liệu hợp lệ")).toEqual([]);
  });
});
