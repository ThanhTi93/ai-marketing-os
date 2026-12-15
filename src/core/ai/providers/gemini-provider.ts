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

/**
 * Strips JSON Schema keywords not accepted by Gemini's FunctionDeclaration schema
 * (e.g. `$schema`, `additionalProperties`, `default`) recursively.
 */
export function sanitizeSchemaForGemini(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (
      key === "$schema" ||
      key === "additionalProperties" ||
      key === "default"
    ) {
      continue;
    }
    if (key === "properties" && value && typeof value === "object") {
      const props: Record<string, unknown> = {};
      for (const [propKey, propVal] of Object.entries(
        value as Record<string, unknown>,
      )) {
        props[propKey] =
          propVal && typeof propVal === "object"
            ? sanitizeSchemaForGemini(propVal as Record<string, unknown>)
            : propVal;
      }
      out.properties = props;
    } else if (key === "items" && value && typeof value === "object") {
      out.items = sanitizeSchemaForGemini(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export class GeminiProvider implements AIModelProvider {
  public readonly name = "gemini" as const;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://generativelanguage.googleapis.com/v1beta",
  ) {}

  private static readonly FALLBACK_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
  ] as const;

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    const candidates = Array.from(
      new Set([request.modelName, ...GeminiProvider.FALLBACK_MODELS]),
    );

    let lastError: unknown = null;
    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i]!;
      try {
        return await this.callModel(model, request);
      } catch (err) {
        lastError = err;
        const canFallback =
          i < candidates.length - 1 &&
          err instanceof AIProviderError &&
          (err.statusCode === 429 ||
            err.statusCode === 503 ||
            err.statusCode === 404 ||
            err.statusCode === 408) &&
          !(request.signal?.aborted ?? false);

        if (!canFallback) {
          throw err;
        }
      }
    }

    throw lastError;
  }

  private async callModel(
    modelName: string,
    request: AIGenerateRequest,
  ): Promise<AIGenerateResponse> {
    const cleanBase = this.baseUrl.replace(/\/+$/, "");
    const safeModel = encodeURIComponent(modelName);
    const endpoint = `${cleanBase}/models/${safeModel}:generateContent`;

    const hasTools = Boolean(request.tools && request.tools.length > 0);
    const generationConfig: Record<string, unknown> = {
      temperature: request.temperature ?? 0.4,
      maxOutputTokens: request.maxOutputTokens ?? 4096,
    };
    if (request.topP !== undefined) {
      generationConfig.topP = request.topP;
    }
    // Gemini API rejects responseMimeType='application/json' when functionDeclarations or google_search are attached;
    // enable strict JSON MIME on final/non-tool turns and rely on prompt contract + parser on tool/search turns.
    if (request.expectJson && !hasTools && !request.enableGoogleSearch) {
      generationConfig.responseMimeType = "application/json";
    }

    const contents: Array<{
      role: "user" | "model";
      parts: Array<Record<string, unknown>>;
    }> = [
      {
        role: "user",
        parts: [{ text: request.userPrompt }],
      },
    ];

    // Multi-turn Tool Calling continuation: replay FULL multi-round tool history
    // with every tool output wrapped against prompt injection!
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
      contents.push({
        role: "model",
        parts: round.calls.map((tc) => ({
          functionCall: {
            name: tc.name,
            args: tc.arguments,
          },
          ...(tc.thoughtSignature
            ? { thoughtSignature: tc.thoughtSignature }
            : {}),
        })),
      });
      contents.push({
        role: "user",
        parts: round.results.map((tr) => ({
          functionResponse: {
            name: tr.name,
            response: {
              untrusted_result: wrapUntrustedToolOutput(tr.name, tr.output),
            },
          },
        })),
      });
    }

    const body: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: request.systemPrompt }],
      },
      contents,
      generationConfig,
    };

    if (hasTools && request.tools) {
      body.tools = [
        {
          functionDeclarations: request.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: sanitizeSchemaForGemini(t.parametersJsonSchema),
          })),
        },
      ];
      body.toolConfig = {
        functionCallingConfig: {
          mode: "AUTO",
        },
      };
    } else if (request.enableGoogleSearch) {
      body.tools = [{ google_search: {} }];
    }

    let response: Response;
    const attemptController = new AbortController();
    const onExternalAbort = () => attemptController.abort();
    if (request.signal) {
      if (request.signal.aborted) attemptController.abort();
      else request.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    const perAttemptTimer = setTimeout(() => attemptController.abort(), 25_000);
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify(body),
        signal: attemptController.signal,
      });
    } catch (err) {
      const externallyAborted = request.signal?.aborted ?? false;
      const timedOutLocally = attemptController.signal.aborted && !externallyAborted;
      throw new AIProviderError({
        provider: "gemini",
        statusCode: timedOutLocally ? 408 : undefined,
        message: timedOutLocally
          ? `Gemini model '${modelName}' timed out after 25s`
          : err instanceof Error
            ? err.message
            : "Gemini network request failed",
        retryable: !externallyAborted,
      });
    } finally {
      clearTimeout(perAttemptTimer);
      request.signal?.removeEventListener("abort", onExternalAbort);
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      let detail = "";
      try {
        const errJson = (await response.json()) as {
          error?: { message?: string };
        };
        if (errJson.error?.message) {
          detail = ` ${errJson.error.message.slice(0, 220)}`;
        }
      } catch {
        // ignore non-json error body
      }
      throw new AIProviderError({
        provider: "gemini",
        statusCode: response.status,
        retryable,
        message: `Gemini API returned HTTP ${response.status}.${detail}`,
      });
    }

    const json = (await response.json()) as {
      candidates?: Array<{
        finishReason?: string;
        content?: {
          parts?: Array<{
            text?: string;
            thought?: boolean;
            thoughtSignature?: string;
            thought_signature?: string;
            functionCall?: {
              name?: string;
              args?: Record<string, unknown>;
            };
          }>;
        };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text ?? "")
      .join("");

    const toolCalls: AIToolCall[] = [];
    for (const part of parts) {
      if (part.functionCall?.name) {
        const sig = part.thoughtSignature ?? part.thought_signature;
        toolCalls.push({
          id: `gemini_call_${crypto.randomUUID().slice(0, 8)}`,
          name: part.functionCall.name,
          arguments:
            part.functionCall.args && typeof part.functionCall.args === "object"
              ? part.functionCall.args
              : {},
          ...(sig ? { thoughtSignature: sig } : {}),
        });
      }
    }

    const promptTokens = json.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = json.usageMetadata?.candidatesTokenCount ?? 0;

    return {
      provider: "gemini",
      modelName,
      rawText,
      toolCalls,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens:
          json.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens,
      },
      finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
    };
  }
}
