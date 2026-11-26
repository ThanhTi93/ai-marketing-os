import "server-only";
import {
  AIProviderError,
  type AIGenerateRequest,
  type AIGenerateResponse,
  type AIModelProvider,
} from "../types";

export class AnthropicProvider implements AIModelProvider {
  public readonly name = "anthropic" as const;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.anthropic.com/v1",
  ) {}

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    const endpoint = `${this.baseUrl.replace(/\/+$/, "")}/messages`;
    const body: Record<string, unknown> = {
      model: request.modelName,
      max_tokens: request.maxOutputTokens ?? 2048,
      temperature: request.temperature ?? 0.4,
      system: request.systemPrompt,
      messages: [{ role: "user", content: request.userPrompt }],
    };

    if (request.topP !== undefined) {
      body.top_p = request.topP;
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
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const rawText = (json.content ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("");
    const promptTokens = json.usage?.input_tokens ?? 0;
    const completionTokens = json.usage?.output_tokens ?? 0;

    return {
      provider: "anthropic",
      modelName: request.modelName,
      rawText,
      toolCalls: [],
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
      finishReason: "stop",
    };
  }
}
