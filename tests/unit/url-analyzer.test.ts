import { describe, expect, it } from "vitest";
import {
  extractSignalsFromHtml,
  isBlockedOrLoginWall,
  synthesizeBusinessProfileSuggestion,
  type ScannedUrlResult,
} from "@/modules/knowledge/url-analyzer";

describe("URL Analyzer & Business Profile Auto-Suggest", () => {
  it("extracts title, meta description, headings, and strips script/style tags safely", () => {
    const html = `
      <html>
        <head>
          <title>TechFlow Studio | Giải pháp AI Marketing</title>
          <meta property="og:site_name" content="TechFlow Studio" />
          <meta name="description" content="Tự động hóa marketing đa kênh cho SME Việt Nam." />
          <style>body { color: red; }</style>
        </head>
        <body>
          <script>alert("xss")</script>
          <h1>Tăng trưởng doanh thu tự động</h1>
          <h2>Dịch vụ quản trị Fanpage &amp; TikTok</h2>
          <p>Chúng tôi cung cấp gói giải pháp trọn gói cho doanh nghiệp vừa và nhỏ.</p>
        </body>
      </html>
    `;
    const signals = extractSignalsFromHtml(html);
    expect(signals.siteName).toBe("TechFlow Studio");
    expect(signals.title).toContain("TechFlow Studio");
    expect(signals.description).toContain("SME Việt Nam");
    expect(signals.headings).toContain("Tăng trưởng doanh thu tự động");
    expect(signals.headings).toContain("Dịch vụ quản trị Fanpage & TikTok");
    expect(signals.excerpt).not.toContain("alert");
    expect(signals.excerpt).not.toContain("color: red");
  });

  it("detects Facebook/TikTok login wall or HTTP 403 transparently", () => {
    expect(
      isBlockedOrLoginWall({
        sourceType: "facebook",
        httpStatus: 200,
        title: "Log in or sign up to view",
        excerpt: "You must log in to continue",
      }),
    ).toBeTruthy();

    expect(
      isBlockedOrLoginWall({
        sourceType: "website",
        httpStatus: 403,
        title: "Forbidden",
        excerpt: "",
      }),
    ).toBeTruthy();

    expect(
      isBlockedOrLoginWall({
        sourceType: "website",
        httpStatus: 200,
        title: "Trang chủ",
        excerpt: "Chào mừng đến với công ty chúng tôi",
      }),
    ).toBeNull();
  });

  it("synthesizes Business Profile & Knowledge Document from mixed scan results", () => {
    const results: ScannedUrlResult[] = [
      {
        sourceType: "website",
        url: "https://techflow.vn",
        finalUrl: "https://techflow.vn/",
        status: "ok",
        httpStatus: 200,
        title: "TechFlow — Nền tảng AI Marketing",
        siteName: "TechFlow",
        description: "Giải pháp tăng trưởng đa kênh cho doanh nghiệp.",
        headings: ["Tự động hóa nội dung", "CRM chăm sóc khách hàng"],
        excerpt: "Chi tiết sản phẩm và bảng giá...",
        note: "OK",
      },
      {
        sourceType: "facebook",
        url: "https://facebook.com/techflow",
        finalUrl: "https://www.facebook.com/techflow",
        status: "blocked",
        httpStatus: 200,
        title: "Log in to Facebook",
        siteName: "",
        description: "",
        headings: [],
        excerpt: "",
        note: "Facebook yêu cầu đăng nhập.",
      },
    ];

    const suggestion = synthesizeBusinessProfileSuggestion(results);
    expect(suggestion.name).toBe("TechFlow");
    expect(suggestion.websiteUrl).toBe("https://techflow.vn/");
    expect(suggestion.description).toContain("Giải pháp tăng trưởng đa kênh");
    expect(suggestion.knowledgeDocContent).toContain("https://techflow.vn/");
    expect(suggestion.knowledgeDocContent).toContain("https://www.facebook.com/techflow");
  });
});
