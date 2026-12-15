import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { evaluateContentQualityGate } from "@/core/evaluation/quality-gate";
import { summarizeWebsiteCmsSchema } from "@/modules/integrations/website-cms-write";

describe("summarizeWebsiteCmsSchema foreign-key lookup", () => {
  it("injects real ID lookup tables for camelCase foreign keys like idMovie -> movies", () => {
    const summary = summarizeWebsiteCmsSchema(
      "vam3dhentai.online",
      {
        movies: [
          { id: 1, name: "Tiên Nghịch", slug: "tien-nghich" },
          { id: 7, name: "Đấu La Đại Lục", slug: "dau-la-dai-luc" },
        ],
        characters: [
          {
            id: 10,
            name: "Vương Lâm",
            slug: "vuong-lam",
            idMovie: 1,
            description: "Nhân vật chính Tiên Nghịch",
          },
        ],
      },
      "characters",
    );

    expect(summary).toContain("BẢNG TRA CỨU KHÓA NGOẠI");
    expect(summary).toContain('Cột "idMovie" → bảng "movies"');
    expect(summary).toContain("id=1: Tiên Nghịch");
    expect(summary).toContain("id=7: Đấu La Đại Lục");
  });

  it("supports snake_case and irregular plural collections like category_id -> categories and idGallery -> ai_galleries", () => {
    const summary = summarizeWebsiteCmsSchema(
      "demo.vn",
      {
        categories: [{ id: 3, name: "Huyền Huyễn" }],
        ai_galleries: [{ id: 12, name: "Bộ ảnh 4K Tiểu Vũ" }],
        items: [
          {
            id: 1,
            name: "Item A",
            category_id: 3,
            idGallery: 12,
          },
        ],
      },
      "items",
    );

    expect(summary).toContain('Cột "category_id" → bảng "categories"');
    expect(summary).toContain("id=3: Huyền Huyễn");
    expect(summary).toContain('Cột "idGallery" → bảng "ai_galleries"');
    expect(summary).toContain("id=12: Bộ ảnh 4K Tiểu Vũ");
  });

  it("scopes existing records to the exact parent entity mentioned in userPrompt so AI avoids duplicates", () => {
    const summary = summarizeWebsiteCmsSchema(
      "vam3dhentai.online",
      {
        movies: [
          { id: 1, name: "Tiên Nghịch" },
          { id: 7, name: "Đấu La Đại Lục" },
        ],
        characters: [
          { id: 10, name: "Vương Lâm", idMovie: 1 },
          { id: 11, name: "Tiểu Vũ", idMovie: 7 },
          { id: 12, name: "Bỉ Bỉ Đông", idMovie: 7 },
        ],
      },
      "characters",
      "Thêm 5 nhân vật mới cho phim Đấu La Đại Lục",
    );

    expect(summary).toContain('ĐÃ CÓ thuộc "Đấu La Đại Lục" (idMovie=7, 2 bản ghi): Tiểu Vũ, Bỉ Bỉ Đông');
  });
});

describe("Quality Gate structured Website CMS guards", () => {
  it("flags fake sample image URLs and broken foreign-key placeholders on non-blog CMS records", () => {
    const res = evaluateContentQualityGate({
      channel: "website",
      title: "Hồ sơ nhân vật mẫu",
      hook: "Giới thiệu chi tiết hồ sơ nhân vật mới chuẩn dữ liệu website.",
      body: JSON.stringify({
        name: "Nhân vật A",
        slug: "nhan-vat-a",
        idMovie: 0,
        imgUrl: "https://cdn.example.com/characters/A_sample.webp",
        description: "Mô tả chi tiết nhân vật theo đúng nguyên tác và cấu trúc website.",
      }),
      cta: "Xem ngay hồ sơ chi tiết nhân vật tại website chính thức.",
      hashtags: [],
      seoMeta: {
        cmsUpdateTarget: {
          integrationId: "int-1",
          collection: "characters",
          action: "create",
        },
      },
    });

    expect(res.issues.some((i) => i.severity === "high" && i.description.includes("idMovie"))).toBe(true);
    expect(res.issues.some((i) => i.severity === "medium" && i.description.includes("imgUrl"))).toBe(true);
    expect(res.finalDecision).toBe("REVISE");
  });
});
