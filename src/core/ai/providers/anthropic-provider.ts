import "server-only";
import crypto from "crypto";
import { wrapUntrustedToolOutput } from "@/core/agent-engine/prompt-security";
import {
  AIProviderError,
  type AIGenerateRequest,
  type AIGenerateResponse,
  type AIModelProvider,
  type AIToolCall,
  type AIToolRoundHistory,
} from "../types";

export class AnthropicProvider implements AIModelProvider {
  public readonly name = "anthropic" as const;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.anthropic.com/v1",
  ) {}

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    const endpoint = `${this.baseUrl.replace(/\/+$/, "")}/messages`;
    const messages: Array<Record<string, unknown>> = [
      { role: "user", content: request.userPrompt },
    ];

    const rounds: AIToolRoundHistory[] =
      request.toolHistory && request.toolHistory.length > 0
        ? request.toolHistory
        : request.priorToolCalls &&
            request.priorToolCalls.length > 0 &&
            request.toolResults &&
            request.toolResults.length > 0
          ? [{ calls: request.priorToolCalls, results: request.toolResults }]
          : [];

    for (const round of rounds) {
      messages.push({
        role: "assistant",
        content: round.calls.map((tc) => ({
          type: "tool_use",
          id: tc.id,
          name: tc.name,
          input: tc.arguments,
        })),
      });
      messages.push({
        role: "user",
        content: round.results.map((tr) => ({
          type: "tool_result",
          tool_use_id: tr.callId,
          content: wrapUntrustedToolOutput(tr.name, tr.output),
        })),
      });
    }

    const body: Record<string, unknown> = {
      model: request.modelName,
      max_tokens: request.maxOutputTokens ?? 4096,
      temperature: request.temperature ?? 0.4,
      system: request.systemPrompt,
      messages,
    };

    if (request.topP !== undefined) {
      body.top_p = request.topP;
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parametersJsonSchema,
      }));
    }

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(body),
        signal: request.signal,
      });
    } catch (err) {
      throw new AIProviderError({
        provider: "anthropic",
        message:
          err instanceof Error
            ? err.message
            : "Anthropic network request failed",
        retryable: !(request.signal?.aborted ?? false),
      });
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new AIProviderError({
        provider: "anthropic",
        statusCode: response.status,
        retryable,
        message: `Anthropic API returned HTTP ${response.status}.`,
      });
    }

    const json = (await response.json()) as {
      content?: Array<{
        type?: string;
        text?: string;
        id?: string;
        name?: string;
        input?: Record<string, unknown>;
      }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const blocks = json.content ?? [];
    const rawText = blocks
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("");

    const toolCalls: AIToolCall[] = [];
    for (const block of blocks) {
      if (block.type === "tool_use" && block.name) {
        toolCalls.push({
          id: block.id || `claude_call_${crypto.randomUUID().slice(0, 8)}`,
          name: block.name,
          arguments:
            block.input && typeof block.input === "object" ? block.input : {},
        });
      }
    }

    const promptTokens = json.usage?.input_tokens ?? 0;
    const completionTokens = json.usage?.output_tokens ?? 0;

    return {
      provider: "anthropic",
      modelName: request.modelName,
      rawText,
      toolCalls,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
      finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
    };
  }
}
