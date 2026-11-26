import "server-only";
import { getAgentSchemaBundle } from "@/config/agent-schemas";
import { estimateCostUsd } from "@/core/ai/pricing";
import {
  AIProviderError,
  type AIGenerateResponse,
  type AIModelProvider,
  type AIProviderName,
  type AIToolCall,
  type AIToolResultMessage,
  type AIToolSpec,
  type AIUsageMetrics,
} from "@/core/ai/types";
import { AppError } from "@/core/errors/app-error";
import {
  createDefaultToolRegistry,
  type ToolRegistry,
} from "@/core/tools/registry";
import { redactSensitiveData } from "@/lib/logger";
import { buildGuardedPrompts } from "./prompt-security";

export interface AgentRuntimeConfig {
  id: string;
  workspaceId: string;
  workspaceName?: string;
  workspaceTimezone?: string;
  name: string;
  role: string;
  objective: string;
  systemPrompt: string;
  promptVersion: number;
  modelProvider: AIProviderName;
  modelName: string;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  inputSchemaKey: string;
  outputSchemaKey: string;
  allowedTools: readonly string[];
  agentPermissions: readonly string[];
  maxExecutionTimeMs: number;
  maxTokenBudget: number;
  maxCostBudgetUsd: number;
}

export interface ExecutionStepRecord {
  stepOrder: number;
  stepType:
    | "validate_input"
    | "load_context"
    | "model_call"
    | "tool_call"
    | "budget_check"
    | "validate_output";
  toolName?: string | null;
  status: "ok" | "denied" | "error";
  summary: string;
  inputPreview?: Record<string, unknown>;
  outputPreview?: Record<string, unknown>;
  durationMs: number;
}

export interface AgentExecutionResult {
  status: "completed" | "failed" | "timeout" | "cancelled";
  outputPayload: Record<string, unknown> | null;
  decisionSummary: string | null;
  usage: AIUsageMetrics;
  estimatedCostUsd: number;
  durationMs: number;
  steps: ExecutionStepRecord[];
  errorCode: string | null;
  errorMessage: string | null;
}

export function extractJsonFromModelText(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new SyntaxError("Empty model response");
  }

  // 1. Direct JSON parse
  try {
    return JSON.parse(trimmed);
  } catch {
    // continue to fenced/brace extraction
  }

  // 2. Markdown ```json ... ``` block anywhere in text
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
  if (fenceMatch?.[1]) {
    return JSON.parse(fenceMatch[1].trim());
  }

  // 3. Outermost JSON object braces fallback
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
  }

  throw new SyntaxError("No valid JSON object found in model output");
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export class AgentExecutor {
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly maxToolRounds: number;
  private readonly maxToolCallsPerRound: number;

  constructor(
    private readonly toolRegistry: ToolRegistry = createDefaultToolRegistry(),
    options?: {
      maxRetries?: number;
      retryDelayMs?: number;
      maxToolRounds?: number;
      maxToolCallsPerRound?: number;
    },
  ) {
    this.maxRetries = options?.maxRetries ?? 2;
    this.retryDelayMs = options?.retryDelayMs ?? 150;
    this.maxToolRounds = options?.maxToolRounds ?? 3;
    this.maxToolCallsPerRound = options?.maxToolCallsPerRound ?? 5;
  }

  async execute(params: {
    agent: AgentRuntimeConfig;
    provider: AIModelProvider;
    inputPayload: unknown;
    businessProfileText?: string;
    contextText?: string;
    actorPermissions: readonly string[];
    externalSignal?: AbortSignal;
    searchKnowledge?: (
      query: string,
      limit?: number,
    ) => Promise<Array<{ documentTitle: string; content: string; score: number }>>;
  }): Promise<AgentExecutionResult> {
    const startedAt = Date.now();
    const steps: ExecutionStepRecord[] = [];
    const usage: AIUsageMetrics = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };

    const addStep = (step: Omit<ExecutionStepRecord, "stepOrder">) => {
      steps.push({
        ...step,
        stepOrder: steps.length + 1,
        inputPreview: step.inputPreview
          ? (redactSensitiveData(step.inputPreview) as Record<string, unknown>)
          : undefined,
        outputPreview: step.outputPreview
          ? (redactSensitiveData(step.outputPreview) as Record<string, unknown>)
          : undefined,
      });
    };

    const inputBundle = getAgentSchemaBundle(params.agent.inputSchemaKey);
    const outputBundle = getAgentSchemaBundle(params.agent.outputSchemaKey);

    // Step 1: Input Validation
    const tValidateIn = Date.now();
    const parsedInput = inputBundle.inputSchema.safeParse(params.inputPayload);
    if (!parsedInput.success) {
      const msg = parsedInput.error.issues
        .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
        .join("; ");
      addStep({
        stepType: "validate_input",
        status: "error",
        summary: `Input không hợp lệ theo schema ${inputBundle.key}: ${msg}`,
        durationMs: Date.now() - tValidateIn,
      });
      return {
        status: "failed",
        outputPayload: null,
        decisionSummary: null,
        usage,
        estimatedCostUsd: 0,
        durationMs: Date.now() - startedAt,
        steps,
        errorCode: "INPUT_VALIDATION_FAILED",
        errorMessage: `Dữ liệu đầu vào không khớp schema '${inputBundle.key}': ${msg}`,
      };
    }

    addStep({
      stepType: "validate_input",
      status: "ok",
      summary: `Input hợp lệ theo schema '${inputBundle.key}'.`,
      durationMs: Date.now() - tValidateIn,
    });

    // Step 2: Context & Prompt Security Boundary + Effective Permission-Filtered Tool Specs
    const tCtx = Date.now();
    const { guardedSystemPrompt, guardedUserPrompt } = buildGuardedPrompts({
      agentName: params.agent.name,
      agentRole: params.agent.role,
      agentObjective: params.agent.objective,
      systemPrompt: params.agent.systemPrompt,
      outputJsonContract: outputBundle.outputJsonContract,
      inputPayload: parsedInput.data as Record<string, unknown>,
      businessProfileText: params.businessProfileText,
      contextText: params.contextText,
    });

    const toolSpecs: AIToolSpec[] = params.agent.allowedTools
      .map((name) => this.toolRegistry.get(name))
      .filter((t): t is NonNullable<typeof t> => {
        if (!t) return false;
        const agentHas =
          params.agent.agentPermissions.includes("*") ||
          params.agent.agentPermissions.includes(t.requiredPermission);
        const actorHas =
          params.actorPermissions.includes("*") ||
          params.actorPermissions.includes(t.requiredPermission);
        return agentHas && actorHas;
      })
      .map((t) => ({
        name: t.name,
        description: t.description,
        parametersJsonSchema: t.parametersJsonSchema,
      }));

    addStep({
      stepType: "load_context",
      status: "ok",
      summary: `Đã bọc dữ liệu chống Prompt Injection (${toolSpecs.length} tool hợp lệ được cấp phép).`,
      durationMs: Date.now() - tCtx,
    });

    // Setup Timeout + External Cancellation AbortController
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(500, params.agent.maxExecutionTimeMs));

    const onExternalAbort = () => controller.abort();
    if (params.externalSignal) {
      if (params.externalSignal.aborted) {
        controller.abort();
      } else {
        params.externalSignal.addEventListener("abort", onExternalAbort, {
          once: true,
        });
      }
    }

    // Cap maxOutputTokens pre-call to respect agent.maxTokenBudget
    const cappedMaxOutputTokens = Math.min(
      params.agent.maxOutputTokens ?? 2048,
      Math.max(128, params.agent.maxTokenBudget),
    );

    const checkBudgets = (): AgentExecutionResult | null => {
      const tBudget = Date.now();
      const estimatedCostUsd = estimateCostUsd(
        params.agent.modelProvider,
        params.agent.modelName,
        usage.promptTokens,
        usage.completionTokens,
      );

      if (usage.totalTokens > params.agent.maxTokenBudget) {
        const msg = `Vượt ngân sách token (${usage.totalTokens} > ${params.agent.maxTokenBudget}).`;
        addStep({
          stepType: "budget_check",
          status: "denied",
          summary: msg,
          durationMs: Date.now() - tBudget,
        });
        return {
          status: "failed",
          outputPayload: null,
          decisionSummary: null,
          usage,
          estimatedCostUsd,
          durationMs: Date.now() - startedAt,
          steps,
          errorCode: "TOKEN_BUDGET_EXCEEDED",
          errorMessage: msg,
        };
      }

      if (estimatedCostUsd > params.agent.maxCostBudgetUsd) {
        const msg = `Vượt ngân sách chi phí ($${estimatedCostUsd} > $${params.agent.maxCostBudgetUsd}).`;
        addStep({
          stepType: "budget_check",
          status: "denied",
          summary: msg,
          durationMs: Date.now() - tBudget,
        });
        return {
          status: "failed",
          outputPayload: null,
          decisionSummary: null,
          usage,
          estimatedCostUsd,
          durationMs: Date.now() - startedAt,
          steps,
          errorCode: "COST_BUDGET_EXCEEDED",
          errorMessage: msg,
        };
      }

      addStep({
        stepType: "budget_check",
        status: "ok",
        summary: `Trong hạn mức (${usage.totalTokens}/${params.agent.maxTokenBudget} tokens, $${estimatedCostUsd}/$${params.agent.maxCostBudgetUsd}).`,
        durationMs: Date.now() - tBudget,
      });
      return null;
    };

    try {
      let priorToolCalls: AIToolCall[] | undefined;
      let toolResults: AIToolResultMessage[] | undefined;
      let finalResponse: AIGenerateResponse | null = null;

      for (let round = 0; round <= this.maxToolRounds; round++) {
        const tModel = Date.now();
        let modelResponse: AIGenerateResponse | null = null;
        let lastError: unknown = null;

        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
          try {
            modelResponse = await params.provider.generate({
              modelName: params.agent.modelName,
              systemPrompt: guardedSystemPrompt,
              userPrompt: guardedUserPrompt,
              temperature: params.agent.temperature,
              maxOutputTokens: cappedMaxOutputTokens,
              topP: params.agent.topP,
              expectJson: true,
              tools: round < this.maxToolRounds ? toolSpecs : [],
              priorToolCalls,
              toolResults,
              signal: controller.signal,
              metadata: {
                outputSchemaKey: outputBundle.key,
                promptVersion: params.agent.promptVersion,
                toolRound: round,
              },
            });
            lastError = null;
            break;
          } catch (err) {
            lastError = err;
            if (controller.signal.aborted) {
              break;
            }
            const retryable =
              err instanceof AIProviderError &&
              err.retryable &&
              attempt < this.maxRetries;
            if (!retryable) {
              break;
            }
            try {
              await abortableSleep(
                this.retryDelayMs * (attempt + 1),
                controller.signal,
              );
            } catch {
              break;
            }
          }
        }

        if (!modelResponse) {
          const status = timedOut
            ? "timeout"
            : params.externalSignal?.aborted
              ? "cancelled"
              : "failed";
          const errorCode = timedOut
            ? "EXECUTION_TIMEOUT"
            : params.externalSignal?.aborted
              ? "EXECUTION_CANCELLED"
              : "AI_PROVIDER_ERROR";
          const errorMessage =
            lastError instanceof Error
              ? lastError.message
              : "Nhà cung cấp AI không phản hồi.";

          addStep({
            stepType: "model_call",
            status: "error",
            summary: `Gọi model ${params.agent.modelProvider}/${params.agent.modelName} thất bại (${errorCode}).`,
            durationMs: Date.now() - tModel,
          });

          return {
            status,
            outputPayload: null,
            decisionSummary: null,
            usage,
            estimatedCostUsd: estimateCostUsd(
              params.agent.modelProvider,
              params.agent.modelName,
              usage.promptTokens,
              usage.completionTokens,
            ),
            durationMs: Date.now() - startedAt,
            steps,
            errorCode,
            errorMessage,
          };
        }

        usage.promptTokens += modelResponse.usage.promptTokens;
        usage.completionTokens += modelResponse.usage.completionTokens;
        usage.totalTokens += modelResponse.usage.totalTokens;

        addStep({
          stepType: "model_call",
          status: "ok",
          summary: `Vòng #${round + 1}: ${modelResponse.provider}/${modelResponse.modelName} phản hồi (${modelResponse.usage.totalTokens} tokens).`,
          durationMs: Date.now() - tModel,
        });

        // Enforce budgets immediately after every model call
        const budgetFailure = checkBudgets();
        if (budgetFailure) {
          return budgetFailure;
        }

        // If no tool calls requested, proceed to structured output validation
        if (modelResponse.toolCalls.length === 0) {
          finalResponse = modelResponse;
          break;
        }

        if (round >= this.maxToolRounds) {
          const msg = `Vượt giới hạn vòng gọi tool (tối đa ${this.maxToolRounds} vòng).`;
          addStep({
            stepType: "tool_call",
            status: "denied",
            summary: msg,
            durationMs: 0,
          });
          return {
            status: "failed",
            outputPayload: null,
            decisionSummary: null,
            usage,
            estimatedCostUsd: estimateCostUsd(
              params.agent.modelProvider,
              params.agent.modelName,
              usage.promptTokens,
              usage.completionTokens,
            ),
            durationMs: Date.now() - startedAt,
            steps,
            errorCode: "TOOL_LOOP_EXCEEDED",
            errorMessage: msg,
          };
        }

        // Execute guarded tool calls and feed results back in the next round
        const boundedCalls = modelResponse.toolCalls.slice(
          0,
          this.maxToolCallsPerRound,
        );
        const collectedResults: AIToolResultMessage[] = [];

        for (const call of boundedCalls) {
          if (controller.signal.aborted) {
            return {
              status: timedOut ? "timeout" : "cancelled",
              outputPayload: null,
              decisionSummary: null,
              usage,
              estimatedCostUsd: estimateCostUsd(
                params.agent.modelProvider,
                params.agent.modelName,
                usage.promptTokens,
                usage.completionTokens,
              ),
              durationMs: Date.now() - startedAt,
              steps,
              errorCode: timedOut ? "EXECUTION_TIMEOUT" : "EXECUTION_CANCELLED",
              errorMessage: "Thực thi bị hủy trong lúc xử lý tool.",
            };
          }

          const tTool = Date.now();
          try {
            const toolOutput = await this.toolRegistry.executeWithGuard({
              toolName: call.name,
              rawInput: call.arguments,
              allowedTools: params.agent.allowedTools,
              agentPermissions: params.agent.agentPermissions,
              ctx: {
                workspaceId: params.agent.workspaceId,
                workspaceName: params.agent.workspaceName,
                workspaceTimezone: params.agent.workspaceTimezone,
                agentId: params.agent.id,
                actorPermissions: params.actorPermissions,
                searchKnowledge: params.searchKnowledge,
              },
            });

            addStep({
              stepType: "tool_call",
              toolName: call.name,
              status: "ok",
              summary: `Thực thi tool '${call.name}' thành công.`,
              inputPreview: call.arguments,
              outputPreview: toolOutput,
              durationMs: Date.now() - tTool,
            });

            collectedResults.push({
              callId: call.id,
              name: call.name,
              output: toolOutput,
            });
          } catch (err) {
            const isDenied = err instanceof AppError && err.code === "FORBIDDEN";
            const msg =
              err instanceof Error ? err.message : "Tool execution failed";
            addStep({
              stepType: "tool_call",
              toolName: call.name,
              status: isDenied ? "denied" : "error",
              summary: msg,
              inputPreview: call.arguments,
              durationMs: Date.now() - tTool,
            });

            return {
              status: "failed",
              outputPayload: null,
              decisionSummary: null,
              usage,
              estimatedCostUsd: estimateCostUsd(
                params.agent.modelProvider,
                params.agent.modelName,
                usage.promptTokens,
                usage.completionTokens,
              ),
              durationMs: Date.now() - startedAt,
              steps,
              errorCode: isDenied
                ? "TOOL_PERMISSION_DENIED"
                : "TOOL_EXECUTION_ERROR",
              errorMessage: msg,
            };
          }
        }

        priorToolCalls = boundedCalls;
        toolResults = collectedResults;
      }

      const estimatedCostUsd = estimateCostUsd(
        params.agent.modelProvider,
        params.agent.modelName,
        usage.promptTokens,
        usage.completionTokens,
      );

      if (!finalResponse) {
        return {
          status: "failed",
          outputPayload: null,
          decisionSummary: null,
          usage,
          estimatedCostUsd,
          durationMs: Date.now() - startedAt,
          steps,
          errorCode: "STRUCTURED_OUTPUT_INVALID",
          errorMessage: "Mô hình không trả về kết quả cuối cùng sau khi gọi tool.",
        };
      }

      // Final Step: Structured Output Validation (Zod)
      const tValidateOut = Date.now();
      let decodedJson: unknown;
      try {
        decodedJson = extractJsonFromModelText(finalResponse.rawText);
      } catch {
        const msg = "Đầu ra từ mô hình AI không phải JSON hợp lệ.";
        addStep({
          stepType: "validate_output",
          status: "error",
          summary: msg,
          durationMs: Date.now() - tValidateOut,
        });
        return {
          status: "failed",
          outputPayload: null,
          decisionSummary: null,
          usage,
          estimatedCostUsd,
          durationMs: Date.now() - startedAt,
          steps,
          errorCode: "STRUCTURED_OUTPUT_INVALID",
          errorMessage: msg,
        };
      }

      const validatedOutput = outputBundle.outputSchema.safeParse(decodedJson);
      if (!validatedOutput.success) {
        const details = validatedOutput.error.issues
          .map((i) => `${i.path.join(".") || "output"}: ${i.message}`)
          .join("; ");
        const msg = `JSON không khớp Output Schema '${outputBundle.key}': ${details}`;
        addStep({
          stepType: "validate_output",
          status: "error",
          summary: msg,
          durationMs: Date.now() - tValidateOut,
        });
        return {
          status: "failed",
          outputPayload: null,
          decisionSummary: null,
          usage,
          estimatedCostUsd,
          durationMs: Date.now() - startedAt,
          steps,
          errorCode: "STRUCTURED_OUTPUT_INVALID",
          errorMessage: msg,
        };
      }

      const safeOutput = validatedOutput.data as Record<string, unknown>;
      const decisionSummary =
        typeof safeOutput.decisionSummary === "string"
          ? safeOutput.decisionSummary
          : "Hoàn tất thực thi có cấu trúc.";

      addStep({
        stepType: "validate_output",
        status: "ok",
        summary: `Đầu ra đạt chuẩn Structured Output Schema '${outputBundle.key}'.`,
        durationMs: Date.now() - tValidateOut,
      });

      return {
        status: "completed",
        outputPayload: safeOutput,
        decisionSummary,
        usage,
        estimatedCostUsd,
        durationMs: Date.now() - startedAt,
        steps,
        errorCode: null,
        errorMessage: null,
      };
    } finally {
      clearTimeout(timeoutId);
      params.externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  }
}
