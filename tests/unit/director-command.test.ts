import { describe, expect, it } from "vitest";
import {
  hasDirectArticleWriteIntent,
  isAgentSleepingError,
  resolveDirectorDelegatedPlan,
  selectDelegatedSpecialists,
} from "@/modules/agents/command-runner";

const ALL_SLUGS = new Set([
  "marketing-director",
  "market-researcher",
  "trend-hunter",
  "idea-generator",
  "content-writer",
  "copywriter",
  "video-creator",
  "seo-specialist",
  "facebook-manager",
  "tiktok-manager",
  "website-manager",
  "lead-generation",
  "sales-assistant",
  "customer-care",
  "content-critic",
  "quality-assurance",
  "data-analyst",
  "growth-optimizer",
]);

describe("AI Marketing Director Dynamic Delegation Routing", () => {
  it("delegates TikTok + Facebook + SEO commands to the exact matching specialists", () => {
    const plan = selectDelegatedSpecialists(
      "Tuần này làm video TikTok, bài Facebook và tối ưu SEO Website kéo traffic",
      "",
      ALL_SLUGS,
      3,
    );
    const slugs = plan.map((p) => p.slug);
    expect(slugs).toEqual(["video-creator", "seo-specialist", "facebook-manager"]);
  });

  it("delegates Lead & Conversion commands to Copywriter + Lead Generation + Growth Optimizer", () => {
    const plan = selectDelegatedSpecialists(
      "Tối ưu bán hàng, thu lead khách hàng tiềm năng và đo KPI tăng trưởng",
      "",
      ALL_SLUGS,
      3,
    );
    const slugs = plan.map((p) => p.slug);
    expect(slugs).toContain("copywriter");
    expect(slugs).toContain("lead-generation");
    expect(slugs).toContain("growth-optimizer");
  });

  it("never delegates back to marketing-director itself and respects maxSpecialists cap", () => {
    const plan = selectDelegatedSpecialists(
      "Làm kế hoạch tổng thể cho doanh nghiệp",
      "",
      ALL_SLUGS,
      2,
    );
    expect(plan.length).toBe(2);
    expect(plan.some((p) => p.slug === "marketing-director")).toBe(false);
  });

  it("can route to CRM, QA, Analytics, and Trend specialists across all 18 agents", () => {
    const plan = selectDelegatedSpecialists(
      "Săn trend nóng, soạn kịch bản CSKH giải đáp FAQ và lập báo cáo số liệu ROI",
      "",
      ALL_SLUGS,
      3,
    );
    const slugs = plan.map((p) => p.slug);
    expect(slugs).toContain("trend-hunter");
    expect(slugs).toContain("customer-care");
    expect(slugs).toContain("data-analyst");
  });

  it("strictly locks specialists to the selected channel so Facebook/Website never mix with video scripts", () => {
    const fbPlan = selectDelegatedSpecialists(
      "Lên nội dung sản phẩm mới",
      "",
      ALL_SLUGS,
      2,
      "facebook",
    );
    expect(fbPlan.map((p) => p.slug)).toEqual(["idea-generator", "facebook-manager"]);

    const tiktokPlan = selectDelegatedSpecialists(
      "Lên nội dung sản phẩm mới",
      "",
      ALL_SLUGS,
      2,
      "tiktok",
    );
    expect(tiktokPlan.map((p) => p.slug)).toEqual(["idea-generator", "video-creator"]);

    const webPlan = selectDelegatedSpecialists(
      "Lên nội dung sản phẩm mới",
      "",
      ALL_SLUGS,
      4,
      "website",
    );
    expect(webPlan.map((p) => p.slug)).toEqual([
      "seo-specialist",
      "trend-hunter",
      "idea-generator",
      "website-manager",
    ]);
  });

  it("isAgentSleepingError accurately distinguishes sleeping/quota errors from other errors", () => {
    expect(
      isAgentSleepingError(
        new Error(
          "💤 AI Agent 'AI Facebook Manager' đang ở chế độ ngủ vì model 'gemini-2.5-flash' đã chạm ngưỡng lượt dùng hôm nay.",
        ),
      ),
    ).toBe(true);
    expect(
      isAgentSleepingError(
        new Error(
          "💤 'AI Marketing Director' đã chuyển sang chế độ ngủ vì model 'gemini-flash-latest' đã dùng 20/20 lượt hôm nay.",
        ),
      ),
    ).toBe(true);
    expect(
      isAgentSleepingError(new Error("Agent is sleeping due to quota")),
    ).toBe(true);
    expect(
      isAgentSleepingError(new Error("Validation failed: title is required")),
    ).toBe(false);
  });

  it("stops at idea-generator (Idea Center) when executionMode is ideas_only", () => {
    const fbIdeasOnly = selectDelegatedSpecialists(
      "Lên nội dung sản phẩm mới",
      "",
      ALL_SLUGS,
      2,
      "facebook",
      "ideas_only",
    );
    expect(fbIdeasOnly.map((p) => p.slug)).toEqual(["idea-generator"]);

    const webIdeasOnly = selectDelegatedSpecialists(
      "Viết bài SEO website kéo traffic",
      "",
      ALL_SLUGS,
      3,
      "website",
      "ideas_only",
    );
    expect(webIdeasOnly.map((p) => p.slug)).toEqual([
      "seo-specialist",
      "trend-hunter",
      "idea-generator",
    ]);

    const autoIdeasOnly = selectDelegatedSpecialists(
      "Viết bài quảng cáo bán hàng và nghiên cứu thị trường",
      "",
      ALL_SLUGS,
      3,
      "auto",
      "ideas_only",
    );
    expect(autoIdeasOnly.map((p) => p.slug)).toContain("idea-generator");
    expect(autoIdeasOnly.map((p) => p.slug)).not.toContain("copywriter");
    expect(autoIdeasOnly.map((p) => p.slug)).not.toContain("content-writer");
    expect(autoIdeasOnly.map((p) => p.slug)).not.toContain("facebook-manager");
  });

  it("includes multi-industry CMS awareness and SEO meta instructions for Website channel tasks", () => {
    const webPlan = selectDelegatedSpecialists(
      "Rà soát GSC và cập nhật sản phẩm, dịch vụ, bài blog trên Web",
      "",
      ALL_SLUGS,
      4,
      "website",
      "auto_draft",
    );
    const seoTask = webPlan.find((p) => p.slug === "seo-specialist")?.taskPrompt ?? "";
    const webMgrTask = webPlan.find((p) => p.slug === "website-manager")?.taskPrompt ?? "";

    expect(seoTask).toContain("website_sitemap_reader");
    expect(seoTask).toContain("gsc_analytics_reader");
    expect(seoTask).toContain("bảng công khai Website");
    expect(webMgrTask).toContain("metaTitle");
    expect(webMgrTask).toContain("products");
    expect(webMgrTask).toContain("Approval Gate");
  });

  it("honors AI Marketing Director's own delegatedSpecialists & tailored taskPrompts while enforcing channel safety", () => {
    const available = new Map(
      [...ALL_SLUGS].map((slug) => [slug, { name: slug, role: "Specialist" }]),
    );

    const plan = resolveDirectorDelegatedPlan({
      directorOutput: {
        delegatedSpecialists: [
          {
            slug: "market-researcher",
            taskPrompt: "Phân tích rào cản giá của khách hàng B2B",
            reason: "Khách đang chê giá cao nên cần đào sâu nỗi đau trước.",
          },
          {
            slug: "video-creator", // Should be filtered out when targetChannel="website"
            taskPrompt: "Làm video TikTok",
            reason: "Thử nghiệm video",
          },
          {
            slug: "sales-assistant",
            taskPrompt: "Soạn kịch bản xử lý từ chối giá cao và chốt lịch hẹn",
            reason: "Trang bị cho sale chốt đơn từ bài SEO.",
          },
        ],
      },
      command: "Tăng chuyển đổi website cho sản phẩm giá cao",
      directorText: "",
      availableAgents: available,
      maxSpecialists: 3,
      targetChannel: "website",
      executionMode: "auto_draft",
    });

    expect(plan.map((p) => p.slug)).toEqual([
      "market-researcher",
      "seo-specialist",
      "website-manager",
    ]);
    expect(plan[0]?.taskPrompt).toContain("rào cản giá");
    expect(plan[1]?.taskPrompt).toContain("SEO Brief");
  });

  it("guarantees the channel writer in auto_draft and orders research -> ideation -> production", () => {
    const available = new Map(
      [...ALL_SLUGS].map((slug) => [slug, { name: slug, role: "Specialist" }]),
    );
    const plan = resolveDirectorDelegatedPlan({
      directorOutput: {
        delegatedSpecialists: [
          { slug: "idea-generator", taskPrompt: "Sinh ý tưởng SEO", reason: "Ý tưởng" },
          { slug: "seo-specialist", taskPrompt: "Soi GSC & Sitemap", reason: "Dữ liệu" },
          { slug: "content-writer", taskPrompt: "Viết bài chung", reason: "Viết bài" },
        ],
      },
      command: "Viết bài SEO cho sản phẩm mới",
      directorText: "",
      availableAgents: available,
      maxSpecialists: 4,
      targetChannel: "website",
      executionMode: "auto_draft",
    });
    expect(plan.map((p) => p.slug)).toEqual([
      "seo-specialist",
      "idea-generator",
      "website-manager",
    ]);
  });

  it("detects direct article-writing intent so 'viết bài...' commands auto-upgrade to auto_draft while honoring 'chỉ ý tưởng'", () => {
    expect(
      hasDirectArticleWriteIntent("viết bài về khóa học lập trình python"),
    ).toBe(true);
    expect(hasDirectArticleWriteIntent("soạn bài SEO gia sư IT Đà Nẵng")).toBe(
      true,
    );
    expect(
      hasDirectArticleWriteIntent("chỉ lên ý tưởng viết bài SEO Python"),
    ).toBe(false);
    expect(
      hasDirectArticleWriteIntent("phân tích đối thủ và lên kế hoạch tháng 12"),
    ).toBe(false);
  });
});
