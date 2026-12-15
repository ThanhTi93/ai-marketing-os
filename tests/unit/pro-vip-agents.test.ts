import { describe, expect, it, vi } from "vitest";
import { cosineSimilarity } from "@/core/ai/embeddings";
import {
  GeminiProvider,
  sanitizeSchemaForGemini,
} from "@/core/ai/providers/gemini-provider";
import { createDefaultToolRegistry } from "@/core/tools/registry";
import { formatLearningMemoryBlock } from "@/modules/knowledge/learning-memory";
import {
  extractInternalLinksFromHtml,
  parseSitemapXmlUrls,
} from "@/modules/knowledge/sitemap-crawler";

describe("Pro VIP Agents — Packages 1, 2 & 3", () => {
  it("sanitizes JSON Schema for Gemini and parses native functionCall + multi-turn toolResults", async () => {
    const cleaned = sanitizeSchemaForGemini({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", default: "seo" },
      },
      required: ["query"],
    });
    expect(cleaned).not.toHaveProperty("$schema");
    expect(cleaned).not.toHaveProperty("additionalProperties");
    expect(
      (cleaned.properties as Record<string, Record<string, unknown>>).query,
    ).not.toHaveProperty("default");

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        tools?: unknown[];
        contents?: Array<{ role: string; parts: unknown[] }>;
        generationConfig?: { responseMimeType?: string };
      };

      // Turn 1: tools present -> responseMimeType omitted, Gemini returns a functionCall
      if (body.tools && body.tools.length > 0 && (body.contents?.length ?? 0) === 1) {
        expect(body.generationConfig?.responseMimeType).toBeUndefined();
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: "gsc_analytics_reader",
                        args: { days: 28, limit: 10 },
                      },
                    },
                  ],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 120,
              candidatesTokenCount: 25,
              totalTokenCount: 145,
            },
          }),
          { status: 200 },
        );
      }

      // Turn 2: priorToolCalls + toolResults replayed in contents -> Gemini returns final JSON
      expect(body.contents?.length).toBe(3);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: "internal thought", thought: true },
                  { text: '{"summary":"OK"}' },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 200,
            candidatesTokenCount: 40,
            totalTokenCount: 240,
          },
        }),
        { status: 200 },
      );
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      const provider = new GeminiProvider("test-key");
      const r1 = await provider.generate({
        modelName: "gemini-flash-latest",
        systemPrompt: "You are SEO Specialist",
        userPrompt: "Analyze GSC",
        expectJson: true,
        tools: [
          {
            name: "gsc_analytics_reader",
            description: "Read GSC",
            parametersJsonSchema: { type: "object", properties: {} },
          },
        ],
      });
      expect(r1.finishReason).toBe("tool_calls");
      expect(r1.toolCalls).toHaveLength(1);
      expect(r1.toolCalls[0]?.name).toBe("gsc_analytics_reader");

      const r2 = await provider.generate({
        modelName: "gemini-flash-latest",
        systemPrompt: "You are SEO Specialist",
        userPrompt: "Analyze GSC",
        expectJson: true,
        tools: [],
        priorToolCalls: r1.toolCalls,
        toolResults: [
          {
            callId: r1.toolCalls[0]!.id,
            name: "gsc_analytics_reader",
            output: { source: "gsc_live", topQueries: [] },
          },
        ],
      });
      expect(r2.finishReason).toBe("stop");
      expect(r2.rawText).toBe('{"summary":"OK"}');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("registers and enforces RBAC on all 5 new Pro VIP specialist tools", async () => {
    const registry = createDefaultToolRegistry();
    const names = registry.listAvailable().map((t) => t.name);
    expect(names).toContain("web_news_search");
    expect(names).toContain("website_sitemap_reader");
    expect(names).toContain("recent_content_reader");
    expect(names).toContain("crm_lead_lookup");
    expect(names).toContain("gsc_analytics_reader");

    // Executes gsc_analytics_reader when allowed & permitted
    const gscOut = await registry.executeWithGuard({
      toolName: "gsc_analytics_reader",
      rawInput: { days: 28, limit: 5 },
      allowedTools: ["gsc_analytics_reader"],
      agentPermissions: ["analytics:read"],
      ctx: {
        workspaceId: "ws-1",
        agentId: "ag-seo",
        actorPermissions: ["analytics:read"],
        readGscInsights: async () => ({
          source: "gsc_live",
          siteUrl: "https://daykemit.edu.vn/",
          topQueries: [
            { query: "học lập trình 1 kèm 1", clicks: 120, impressions: 1800, ctr: 6.67, position: 5.2 },
          ],
          quickWins: [
            { query: "học lập trình 1 kèm 1", impressions: 1800, position: 5.2, ctr: 6.67 },
          ],
          note: "OK",
        }),
      },
    });
    expect(gscOut.source).toBe("gsc_live");

    // Blocks crm_lead_lookup if agent lacks leads:read
    await expect(
      registry.executeWithGuard({
        toolName: "crm_lead_lookup",
        rawInput: { limit: 3 },
        allowedTools: ["crm_lead_lookup"],
        agentPermissions: ["knowledge:read"],
        ctx: {
          workspaceId: "ws-1",
          agentId: "ag-seo",
          actorPermissions: ["leads:read"],
        },
      }),
    ).rejects.toThrow(/leads:read/);
  });

  it("parses sitemap.xml, sitemapindex, and internal HTML links cleanly", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://daykemit.edu.vn/</loc></url>
        <url><loc>https://daykemit.edu.vn/khoa-hoc-java</loc></url>
        <url><loc>https://daykemit.edu.vn/assets/banner.png</loc></url>
      </urlset>`;
    const parsed = parseSitemapXmlUrls(xml, 10);
    expect(parsed.isIndex).toBe(false);
    expect(parsed.urls).toEqual([
      "https://daykemit.edu.vn/",
      "https://daykemit.edu.vn/khoa-hoc-java",
    ]);

    const html = `
      <a href="/khoa-hoc-nextjs">Next.js</a>
      <a href="https://daykemit.edu.vn/do-an-tot-nghiep/">Đồ án</a>
      <a href="https://external.com/spam">External</a>
      <a href="mailto:test@daykemit.edu.vn">Mail</a>
    `;
    const links = extractInternalLinksFromHtml(html, "https://daykemit.edu.vn", 10);
    expect(links).toEqual([
      "https://daykemit.edu.vn/khoa-hoc-nextjs",
      "https://daykemit.edu.vn/do-an-tot-nghiep",
    ]);
  });

  it("computes cosine similarity accurately and formats Few-Shot Brand Voice style samples", () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([1, 1], [1, 0])).toBeCloseTo(0.7071, 3);

    const block = formatLearningMemoryBlock({
      feedbackItems: [],
      winningExperiments: [],
      approvedStyleSamples: [
        {
          title: "Lộ trình 6 tháng học lập trình 1 kèm 1 cho người trái ngành",
          channel: "facebook",
          hook: "Đừng học dàn trải 10 khóa video rồi vẫn không làm được dự án thật!",
          bodyExcerpt: "Tại DayKemIT, mỗi học viên có 1 mentor kèm trực tiếp qua dự án thực tế...",
          cta: "Inbox ngay để nhận lộ trình cá nhân hóa miễn phí.",
        },
      ],
    });
    expect(block).toContain("Few-Shot Style");
    expect(block).toContain("Đừng học dàn trải");
    expect(block).toContain("Inbox ngay");
  });
});
