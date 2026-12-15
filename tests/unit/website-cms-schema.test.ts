import { describe, expect, it } from "vitest";
import { summarizeWebsiteCmsSchema } from "@/modules/integrations/website-cms-write";

describe("Website CMS Dynamic Table Schema Inspector", () => {
  it("extracts editable columns, real categories, and sample tags while skipping protected tables and forbidden columns", () => {
    const summary = summarizeWebsiteCmsSchema("daykemit.edu.vn", {
      blog_posts: [
        {
          id: "uuid-1",
          created_at: "2026-12-01",
          id_author: "admin",
          title: "Java Spring Boot hay NodeJS",
          slug: "java-spring-boot-hay-nodejs",
          summary: "So sánh chi tiết",
          category: "Kinh nghiệm thực chiến",
          tags: ["spring boot", "nodejs nestjs", "fintech"],
          meta_title: "Java vs NodeJS",
          meta_description: "Phân tích chuyên sâu",
          status: "published",
        },
        {
          id: "uuid-2",
          title: "Lộ trình Python",
          category: "Lộ trình học tập",
          tags: ["python", "lập trình 1 kèm 1"],
        },
      ],
      products: [
        {
          id: 10,
          name: "Ghế Công Thái Học Pro",
          price: 4500000,
          category: "Nội thất văn phòng",
          in_stock: true,
        },
      ],
      accounts: [{ id: 1, email: "secret@example.com", password_hash: "xxx" }],
    });

    expect(summary).toContain("daykemit.edu.vn");
    expect(summary).toContain("Bảng blog_posts (2 dòng)");
    expect(summary).toContain("title:string");
    expect(summary).toContain("tags:array");
    expect(summary).toContain("Kinh nghiệm thực chiến");
    expect(summary).toContain("Lộ trình học tập");
    expect(summary).toContain("spring boot");
    expect(summary).toContain("Bảng products (1 dòng)");
    expect(summary).toContain("price:number");
    // Must NEVER expose forbidden columns or blocked tables
    expect(summary).not.toContain("id:string");
    expect(summary).not.toContain("created_at:");
    expect(summary).not.toContain("id_author:");
    expect(summary).not.toContain("accounts");
    expect(summary).not.toContain("password_hash");
  });
});
