import { describe, expect, it } from "vitest";
import { buildGuardedPrompts } from "@/core/agent-engine/prompt-security";
import { MockAIProvider } from "@/core/ai/providers/mock-provider";

describe("QA Regression Fixes — MockAIProvider Clean Prompt Extraction (BUG-05)", () => {
  it("extracts input.prompt cleanly from real buildGuardedPrompts(<untrusted_user_input>) without leaking raw JSON braces", async () => {
    const provider = new MockAIProvider();

    const guardedResearch = buildGuardedPrompts({
      agentName: "AI Market Researcher",
      agentRole: "Researcher",
      agentObjective: "Research market",
      systemPrompt: "Research market cleanly",
      outputJsonContract: "{}",
      businessProfileText: "Thương hiệu mẫu",
      inputPayload: {
        prompt: "Nghiên cứu thị trường về chủ đề: AI Marketing cho SMEs",
        marketSegment: "SMEs",
      },
    });

    const researchRes = await provider.generate({
      systemPrompt: guardedResearch.guardedSystemPrompt,
      userPrompt: guardedResearch.guardedUserPrompt,
      modelName: "mock-marketing-v1",
      metadata: { outputSchemaKey: "research_report_v1", promptVersion: 1 },
    });

    const parsedResearch = JSON.parse(researchRes.rawText) as {
      topic: string;
    };
    expect(parsedResearch.topic).toContain("AI Marketing cho SMEs");
    expect(parsedResearch.topic).not.toContain('{"prompt"');
    expect(parsedResearch.topic).not.toContain('{ "prompt"');

    const guardedDraft = buildGuardedPrompts({
      agentName: "AI Content Writer",
      agentRole: "Writer",
      agentObjective: "Write content",
      systemPrompt: "Write content cleanly",
      outputJsonContract: "{}",
      inputPayload: {
        prompt: "Viết bài Facebook về tối ưu chuyển đổi cho SMEs",
        channel: "facebook",
      },
    });

    const draftRes = await provider.generate({
      systemPrompt: guardedDraft.guardedSystemPrompt,
      userPrompt: guardedDraft.guardedUserPrompt,
      modelName: "mock-marketing-v1",
      metadata: { outputSchemaKey: "content_draft_v1", promptVersion: 1 },
    });

    const parsedDraft = JSON.parse(draftRes.rawText) as { body: string };
    expect(parsedDraft.body).toContain(
      "Viết bài Facebook về tối ưu chuyển đổi cho SMEs",
    );
    expect(parsedDraft.body).not.toContain('"prompt":');
  });
});
