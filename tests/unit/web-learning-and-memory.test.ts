import { describe, expect, it } from "vitest";
import { formatLearningMemoryBlock } from "@/modules/knowledge/learning-memory";
import {
  formatWebKnowledgeDigest,
  parseGoogleNewsRss,
} from "@/modules/knowledge/web-learning";

describe("Internet Web Learning & Workspace Learning Memory", () => {
  it("parses Google News RSS XML safely and strips CDATA/HTML", () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title><![CDATA[Xu hướng học lập trình AI 1 kèm 1 tăng mạnh năm 2026]]></title>
          <link>https://example.vn/bai-viet-1</link>
          <pubDate>Fri, 27 Nov 2026 04:00:00 GMT</pubDate>
          <source url="https://example.vn">VnTech</source>
        </item>
        <item>
          <title>Nhu cầu tuyển dụng kỹ sư phần mềm &amp; AI tại Việt Nam</title>
          <link>https://example.vn/bai-viet-2</link>
          <pubDate>Thu, 26 Nov 2026 10:00:00 GMT</pubDate>
          <source>CafeIT</source>
        </item>
      </channel></rss>`;

    const items = parseGoogleNewsRss(sampleXml, 5);
    expect(items).toHaveLength(2);
    expect(items[0]?.title).toContain("Xu hướng học lập trình AI");
    expect(items[0]?.source).toBe("VnTech");
    expect(items[1]?.title).toContain("&");

    const digest = formatWebKnowledgeDigest("lập trình AI", items);
    expect(digest.documentTitle).toContain("Học từ Internet");
    expect(digest.documentContent).toContain("VnTech");
    expect(digest.documentContent).toContain("https://example.vn/bai-viet-1");
  });

  it("formats workspace learning memory from human evaluations, winning experiments, and QA strengths", () => {
    const block = formatLearningMemoryBlock({
      feedbackItems: [
        {
          score: 92,
          verdict: "PASS",
          feedback: "Viết ngắn gọn, nhấn mạnh học 1 kèm 1 có mentor kèm sát.",
        },
      ],
      winningExperiments: [
        {
          title: "Hook lộ trình chuyển ngành IT 6 tháng",
          hypothesis: "Tăng CTR Facebook thêm 25%",
          outcome: "CTR tăng từ 2.1% lên 3.4%",
        },
      ],
      topContentStrengths: ["CTA rõ ràng, có dẫn chứng khóa học cụ thể"],
    });

    expect(block).toContain("BỘ NHỚ KINH NGHIỆM");
    expect(block).toContain("nhấn mạnh học 1 kèm 1");
    expect(block).toContain("CTR tăng từ 2.1% lên 3.4%");
    expect(block).toContain("CTA rõ ràng");

    expect(
      formatLearningMemoryBlock({
        feedbackItems: [],
        winningExperiments: [],
        topContentStrengths: [],
      }),
    ).toBe("");
  });
});
