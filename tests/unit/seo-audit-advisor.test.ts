import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  buildFallbackSeoAuditPlan,
  buildSeoAuditModelAttempts,
  extractHtmlSeoSignals,
  parseRobotsTxtSignals,
  parseSeoAuditPlanJson,
} from "@/modules/agents/seo-audit-advisor";
import { computeGscKpiSummary } from "@/modules/integrations/gsc-reader";

describe("AI SEO Audit & Optimization Advisor", () => {
  it("parses structured JSON audit plan from Google Search Grounding output", () => {
    const raw = [
      "```json",
      JSON.stringify({
        executiveSummary: "Website có 4 từ khóa Quick-Win đang đứng vị trí 5-10 cần tối ưu CTR.",
        seoHealthScore: 76,
        quickWinOptimizations: [
          {
            query: "nhân vật thế giới hoàn mỹ",
            currentPosition: "Vị trí 6.5",
            impressions: 950,
            issue: "Meta Title chưa chứa từ khóa chính ở đầu.",
            concreteFix: "Đổi Meta Title và chèn 3 internal link từ trang phim chính.",
            suggestedTitleOrMeta: "Danh sách nhân vật Thế Giới Hoàn Mỹ 3D đầy đủ nhất",
          },
        ],
        contentGapOpportunities: [
          {
            topic: "Hồ sơ nhân vật Liễu Thần & Thạch Hạo",
            targetCollection: "characters",
            searchIntent: "informational",
            whyItWins: "Lượng tìm kiếm tăng mạnh theo tập phim mới.",
            readyDirectorCommand: "Thêm hồ sơ nhân vật mới cho bảng characters phim Thế Giới Hoàn Mỹ.",
          },
        ],
        technicalAndStructureFixes: [
          {
            area: "internal_link",
            priority: "high",
            issue: "Thiếu liên kết chéo giữa trang nhân vật và tập phim.",
            solution: "Gắn block tập phim liên quan ngay dưới mỗi trang nhân vật.",
            expectedImpact: "Tăng time-on-site và tốc độ index trang mới.",
          },
        ],
        roadmap30Days: [
          {
            week: "Tuần 1",
            focus: "Đẩy Quick-Win GSC",
            deliverables: ["Sửa Meta Title 5 trang top hiển thị"],
          },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseSeoAuditPlanJson(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.seoHealthScore).toBe(76);
    expect(parsed?.quickWinOptimizations).toHaveLength(1);
    expect(parsed?.technicalAndStructureFixes[0]?.area).toBe("internal_link");
  });

  it("builds a complete fallback SEO optimization plan from GSC & Internet signals", () => {
    const plan = buildFallbackSeoAuditPlan({
      brandName: "Vam3D",
      industry: "Hoạt hình 3D",
      websiteUrl: "https://www.vam3dhentai.online",
      collectionNames: ["movies", "characters", "ai_galleries"],
      quickWins: [{ query: "hoạt hình 3d vietsub", position: 8.1, impressions: 640 }],
      topQueries: [{ query: "đấu la đại lục", clicks: 90, impressions: 2400 }],
      webTitles: ["Top phim hoạt hình 3D Trung Quốc đáng xem"],
    });

    expect(plan.quickWinOptimizations).toHaveLength(1);
    expect(plan.contentGapOpportunities.length).toBeGreaterThanOrEqual(2);
    expect(plan.technicalAndStructureFixes.length).toBeGreaterThanOrEqual(3);
    expect(plan.roadmap30Days).toHaveLength(4);
  });

  it("coerces loose Gemini JSON types (numeric position, string impressions, enum aliases, long strings)", () => {
    const looseRaw = JSON.stringify({
      executiveSummary: "Tóm tắt chi tiết ".repeat(40),
      seoHealthScore: "105",
      quickWinOptimizations: [
        {
          query: "phim hoạt hình 3d vietsub",
          currentPosition: 7.2,
          impressions: "640",
          issue: "CTR thấp do tiêu đề chung chung.",
          concreteFix: "Thêm năm và từ khóa chính vào đầu Meta Title.",
          suggestedTitleOrMeta: "Phim Hoạt Hình 3D Vietsub 4K Mới Nhất",
        },
      ],
      contentGapOpportunities: [
        {
          topic: "Top nhân vật nữ Thế Giới Hoàn Mỹ",
          targetCollection: "characters",
          searchIntent: "INFO",
          whyItWins: "Nhu cầu tìm kiếm tăng mạnh.",
          readyDirectorCommand: "Thêm nhân vật nữ bảng characters",
        },
      ],
      technicalAndStructureFixes: [
        {
          area: "content_structure",
          priority: "HIGH",
          issue: "Thiếu thẻ H1 chuẩn.",
          solution: "Đảm bảo mỗi trang chỉ có đúng 1 thẻ H1.",
          expectedImpact: "Cải thiện độ rõ chủ đề với Googlebot.",
        },
      ],
      roadmap30Days: [
        {
          week: "Tuần 1",
          focus: "Sửa lỗi kỹ thuật On-page",
          deliverables: ["Bổ sung canonical và alt ảnh"],
        },
      ],
    });

    const parsed = parseSeoAuditPlanJson(looseRaw);
    expect(parsed).not.toBeNull();
    expect(parsed?.seoHealthScore).toBe(100);
    expect(parsed?.quickWinOptimizations[0]?.currentPosition).toContain("7.2");
    expect(parsed?.quickWinOptimizations[0]?.impressions).toBe(640);
    expect(parsed?.contentGapOpportunities[0]?.searchIntent).toBe("informational");
    expect(parsed?.technicalAndStructureFixes[0]?.area).toBe("on_page");
    expect(parsed?.technicalAndStructureFixes[0]?.priority).toBe("high");
  });

  it("extracts real technical SEO signals from live HTML", () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Vam3D - Phim Hoạt Hình 3D Tiên Hiệp 4K</title>
          <meta name="description" content="Xem phim hoạt hình 3D tiên hiệp chất lượng 4K vietsub cập nhật liên tục mỗi ngày." />
          <link rel="canonical" href="https://www.vam3dhentai.online/" />
          <meta property="og:image" content="https://www.vam3dhentai.online/og.webp" />
          <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Vam3D"}</script>
          <script type="application/ld+json">[{"@type":"Organization"},{"@type":"BreadcrumbList"}]</script>
        </head>
        <body>
          <h1>Phim Hoạt Hình 3D 4K</h1>
          <h2>Phim Hot</h2>
          <h2>Nhân Vật Nổi Bật</h2>
          <img src="/a.webp" alt="Nguyệt Thiền" />
          <img src="/b.webp" alt="" />
          <img src="/c.webp" />
        </body>
      </html>
    `;

    const signals = extractHtmlSeoSignals(html, "https://www.vam3dhentai.online");
    expect(signals.title).toBe("Vam3D - Phim Hoạt Hình 3D Tiên Hiệp 4K");
    expect(signals.titleLength).toBeGreaterThan(20);
    expect(signals.metaDescriptionLength).toBeGreaterThan(40);
    expect(signals.h1Count).toBe(1);
    expect(signals.h2Count).toBe(2);
    expect(signals.hasCanonical).toBe(true);
    expect(signals.hasOgImage).toBe(true);
    expect(signals.jsonLdTypes).toEqual(
      expect.arrayContaining(["WebSite", "Organization", "BreadcrumbList"]),
    );
    expect(signals.imgTotal).toBe(3);
    expect(signals.imgMissingAlt).toBe(2);
  });

  it("builds ordered Multi-Key -> Multi-Model -> Multi-Provider failover attempts", () => {
    const attempts = buildSeoAuditModelAttempts({
      preferredProvider: "gemini",
      preferredModel: "gemini-2.5-pro",
      seoSpecialistConfig: { provider: "gemini", model: "gemini-2.5-flash" },
      activeProviders: [
        {
          provider: "gemini",
          apiKey: "key-gemini-111111",
          baseUrl: null,
          defaultModel: "gemini-2.5-flash",
        },
        {
          provider: "openai",
          apiKey: "key-openai-222222",
          baseUrl: null,
          defaultModel: "gpt-4o-mini",
        },
      ],
      maxAttempts: 6,
    });

    expect(attempts.length).toBeGreaterThanOrEqual(4);
    expect(attempts[0]).toMatchObject({
      providerName: "gemini",
      modelName: "gemini-2.5-pro",
      useGoogleSearch: true,
    });
    expect(attempts.some((a) => a.modelName === "gemini-2.5-flash")).toBe(true);
    expect(attempts.some((a) => a.modelName === "gemini-2.5-flash-lite" && !a.useGoogleSearch)).toBe(true);
    expect(
      attempts.some(
        (a) =>
          a.providerName === "openai" &&
          a.modelName === "gpt-4o-mini" &&
          !a.useGoogleSearch,
      ),
    ).toBe(true);
  });

  it("parses robots.txt directives including Sitemap and Disallow-all detection", () => {
    const healthy = parseRobotsTxtSignals(
      "User-agent: *\nDisallow: /admin\nSitemap: https://example.com/sitemap.xml\n",
    );
    expect(healthy.reachable).toBe(true);
    expect(healthy.hasSitemapDirective).toBe(true);
    expect(healthy.blocksAll).toBe(false);
    expect(healthy.disallowCount).toBe(1);

    const blocked = parseRobotsTxtSignals("User-agent: *\nDisallow: /\n");
    expect(blocked.blocksAll).toBe(true);
    expect(blocked.hasSitemapDirective).toBe(false);
  });

  it("computes GSC KPI summary deltas and low-CTR opportunities accurately", () => {
    const summary = computeGscKpiSummary({
      periodDays: 28,
      topQueries: [
        { query: "phim 3d tiên hiệp", clicks: 2, impressions: 500, ctr: 0.4, position: 8.5 },
        { query: "đấu la đại lục", clicks: 80, impressions: 1000, ctr: 8.0, position: 2.3 },
      ],
      currentTotals: { clicks: 120, impressions: 2400, ctr: 0.05, position: 6.4 },
      previousTotals: { clicks: 100, impressions: 2000 },
    });

    expect(summary.totalClicks).toBe(120);
    expect(summary.clicksDeltaPct).toBe(20);
    expect(summary.impressionsDeltaPct).toBe(20);
    expect(summary.avgCtr).toBe(5);
    expect(summary.avgPosition).toBe(6.4);
    expect(summary.lowCtrOpportunities).toHaveLength(1);
    expect(summary.lowCtrOpportunities[0]?.query).toBe("phim 3d tiên hiệp");
  });
});
