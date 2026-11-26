import "server-only";
import { wrapUntrustedToolOutput } from "@/core/agent-engine/prompt-security";
import {
  AIProviderError,
  type AIGenerateRequest,
  type AIGenerateResponse,
  type AIModelProvider,
  type AIToolCall,
} from "../types";

export class OpenAIProvider implements AIModelProvider {
  public readonly name = "openai" as const;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.openai.com/v1",
  ) {}

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    const endpoint = `${this.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const messages: Array<Record<string, unknown>> = [
      { role: "system", content: request.systemPrompt },
      { role: "user", content: request.userPrompt },
    ];

    if (
      request.priorToolCalls &&
      request.priorToolCalls.length > 0 &&
      request.toolResults &&
      request.toolResults.length > 0
    ) {
      messages.push({
        role: "assistant",
        content: null,
        tool_calls: request.priorToolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        })),
      });
      for (const tr of request.toolResults) {
        messages.push({
          role: "tool",
          tool_call_id: tr.callId,
          content: wrapUntrustedToolOutput(tr.name, tr.output),
        });
      }
    }

    const body: Record<string, unknown> = {
      model: request.modelName,
      messages,
      temperature: request.temperature ?? 0.4,
      max_tokens: request.maxOutputTokens ?? 2048,
    };

    if (request.topP !== undefined) {
      body.top_p = request.topP;
    }
    if (request.expectJson) {
      body.response_format = { type: "json_object" };
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parametersJsonSchema,
        },
      }));
    }

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: request.signal,
      });
    } catch (err) {
      throw new AIProviderError({
        provider: "openai",
        message:
          err instanceof Error ? err.message : "OpenAI network request failed",
        retryable: !(request.signal?.aborted ?? false),
      });
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new AIProviderError({
        provider: "openai",
        statusCode: response.status,
        retryable,
        message: `OpenAI API returned HTTP ${response.status}.`,
      });
    }

    const json = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const choice = json.choices?.[0];
    const rawText = choice?.message?.content ?? "";
    const toolCalls: AIToolCall[] = (choice?.message?.tool_calls ?? []).map(
      (tc, idx) => {
        let parsedArgs: Record<string, unknown> = {};
        if (tc.function?.arguments) {
          try {
            const decoded = JSON.parse(tc.function.arguments);
            if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
              throw new Error("Tool arguments must be a JSON object");
            }
            parsedArgs = decoded as Record<string, unknown>;
          } catch {
            throw new AIProviderError({
              provider: "openai",
              message: `Malformed JSON arguments returned for tool '${tc.function?.name ?? "unknown"}'.`,
              retryable: false,
            });
          }
        }
        return {
          id: tc.id ?? `call_${idx}`,
          name: tc.function?.name ?? "unknown",
          arguments: parsedArgs,
        };
      },
    );

    const promptTokens = json.usage?.prompt_tokens ?? 0;
    const completionTokens = json.usage?.completion_tokens ?? 0;
    const finishReason =
      toolCalls.length > 0
        ? "tool_calls"
        : choice?.finish_reason === "length"
          ? "length"
          : "stop";

    return {
      provider: "openai",
      modelName: request.modelName,
      rawText,
      toolCalls,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: json.usage?.total_tokens ?? promptTokens + completionTokens,
      },
      finishReason,
    };
  }
}
