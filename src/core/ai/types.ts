import "server-only";
export {
  SUPPORTED_AI_PROVIDERS,
  type AIProviderName,
} from "@/config/ai-providers";
import type { AIProviderName } from "@/config/ai-providers";

export interface AIToolSpec {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

export interface AIToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Preserved for Gemini 3+ thinking models which require echoing thoughtSignature on tool continuations. */
  thoughtSignature?: string;
}

export interface AIToolResultMessage {
  callId: string;
  name: string;
  output: Record<string, unknown>;
}

export interface AIToolRoundHistory {
  calls: AIToolCall[];
  results: AIToolResultMessage[];
}

export interface AIGenerateRequest {
  modelName: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  expectJson?: boolean;
  /** Enable native Google Search Grounding (GeminiProvider) for live factual verification. */
  enableGoogleSearch?: boolean;
  tools?: AIToolSpec[];
  /** Full multi-round tool conversation history (preferred over single-round priorToolCalls/toolResults). */
  toolHistory?: AIToolRoundHistory[];
  priorToolCalls?: AIToolCall[];
  toolResults?: AIToolResultMessage[];
  signal?: AbortSignal;
  metadata?: {
    outputSchemaKey?: string;
    promptVersion?: number;
    toolRound?: number;
  };
}

export interface AIUsageMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AIGenerateResponse {
  provider: AIProviderName;
  modelName: string;
  rawText: string;
  toolCalls: AIToolCall[];
  usage: AIUsageMetrics;
  finishReason: "stop" | "tool_calls" | "length" | "error";
}

export class AIProviderError extends Error {
  public readonly provider: AIProviderName;
  public readonly statusCode: number | null;
  public readonly retryable: boolean;

  constructor(params: {
    provider: AIProviderName;
    message: string;
    statusCode?: number | null;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = "AIProviderError";
    this.provider = params.provider;
    this.statusCode = params.statusCode ?? null;
    this.retryable = params.retryable ?? false;
  }
}

export interface AIModelProvider {
  readonly name: AIProviderName;
  generate(request: AIGenerateRequest): Promise<AIGenerateResponse>;
}
