import { describe, expect, it } from "vitest";
import {
  htmlToCleanMarkdown,
  isWordPressEndpoint,
} from "@/lib/html-to-markdown";

describe("htmlToCleanMarkdown & CMS endpoint detection", () => {
  it("converts semantic HTML headings, tables, lists, blockquotes, and links into clean Markdown without raw HTML tags", () => {
    const html = `
      <h1>Duplicate H1 Should Be Removed</h1>
      <h2>Vì sao nên học lập trình 1 kèm 1?</h2>
      <p>Mô hình <strong>học lập trình tại Đà Nẵng</strong> cùng Senior giúp tiết kiệm thời gian. Xem <a href="https://www.daykemit.edu.vn/courses">khóa học</a>.</p>
      <h3>So sánh mô hình học</h3>
      <table>
        <thead>
          <tr><th>Tiêu chí</th><th>Lớp đông</th><th>1 kèm 1</th></tr>
        </thead>
        <tbody>
          <tr><td>Tương tác</td><td>Ít</td><td><strong>100%</strong></td></tr>
        </tbody>
      </table>
      <ul>
        <li>Code review từng dòng</li>
        <li>Học từ dự án thực tế</li>
      </ul>
      <blockquote>Đăng ký học thử miễn phí ngay hôm nay!</blockquote>
    `;

    const md = htmlToCleanMarkdown(html);
    expect(md).not.toContain("<h1");
    expect(md).not.toContain("<h2");
    expect(md).not.toContain("<table");
    expect(md).not.toContain("<p>");
    expect(md).not.toContain("<strong>");
    expect(md).toContain("## Vì sao nên học lập trình 1 kèm 1?");
    expect(md).toContain("### So sánh mô hình học");
    expect(md).toContain("| Tiêu chí | Lớp đông | 1 kèm 1 |");
    expect(md).toContain("| --- | --- | --- |");
    expect(md).toContain("| Tương tác | Ít | 100% |");
    expect(md).toContain("- Code review từng dòng");
    expect(md).toContain("> Đăng ký học thử miễn phí ngay hôm nay!");
    expect(md).toContain("khóa học (https://www.daykemit.edu.vn/courses)");
  });

  it("leaves already-clean Markdown untouched", () => {
    const existingMd = "## Tiêu đề\n\nĐoạn văn bình thường.\n\n- Mục 1\n- Mục 2";
    expect(htmlToCleanMarkdown(existingMd)).toBe(existingMd);
  });

  it("detects WordPress endpoints vs custom Next.js/CMS endpoints", () => {
    expect(
      isWordPressEndpoint("https://example.com/wp-json/wp/v2/posts"),
    ).toBe(true);
    expect(
      isWordPressEndpoint("https://www.daykemit.edu.vn/api/cms/posts"),
    ).toBe(false);
  });
});
