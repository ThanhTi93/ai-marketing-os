import "server-only";
import {
  AIProviderError,
  type AIGenerateRequest,
  type AIGenerateResponse,
  type AIModelProvider,
} from "../types";

export class GeminiProvider implements AIModelProvider {
  public readonly name = "gemini" as const;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://generativelanguage.googleapis.com/v1beta",
  ) {}

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    const cleanBase = this.baseUrl.replace(/\/+$/, "");
    const safeModel = encodeURIComponent(request.modelName);
    const endpoint = `${cleanBase}/models/${safeModel}:generateContent`;

    const generationConfig: Record<string, unknown> = {
      temperature: request.temperature ?? 0.4,
      maxOutputTokens: request.maxOutputTokens ?? 2048,
    };
    if (request.topP !== undefined) {
      generationConfig.topP = request.topP;
    }
    if (request.expectJson) {
      generationConfig.responseMimeType = "application/json";
    }

    const body: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: request.systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: request.userPrompt }],
        },
      ],
      generationConfig,
    };

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify(body),
        signal: request.signal,
      });
    } catch (err) {
      throw new AIProviderError({
        provider: "gemini",
        message:
          err instanceof Error ? err.message : "Gemini network request failed",
        retryable: !(request.signal?.aborted ?? false),
      });
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new AIProviderError({
        provider: "gemini",
        statusCode: response.status,
        retryable,
        message: `Gemini API returned HTTP ${response.status}.`,
      });
    }

    const json = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts.map((p) => p.text ?? "").join("");
    const promptTokens = json.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = json.usageMetadata?.candidatesTokenCount ?? 0;

    return {
      provider: "gemini",
      modelName: request.modelName,
      rawText,
      toolCalls: [],
      usage: {
        promptTokens,
        completionTokens,
        totalTokens:
          json.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens,
      },
      finishReason: "stop",
    };
  }
}
