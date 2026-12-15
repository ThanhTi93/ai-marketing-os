import "server-only";
import { getEnvApiKeyForProvider } from "@/config/ai-providers";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

const GEMINI_EMBEDDING_MODELS = [
  "text-embedding-004",
  "gemini-embedding-001",
] as const;

/**
 * Computes cosine similarity (0..1 clamped for positive semantic similarity) between two vectors.
 */
export function cosineSimilarity(
  vecA: readonly number[],
  vecB: readonly number[],
): number {
  if (vecA.length === 0 || vecA.length !== vecB.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i] ?? 0;
    const b = vecB[i] ?? 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

/**
 * Generates a dense semantic embedding vector using Google Gemini Embedding API.
 * - Returns `null` in `NODE_ENV === "test"` or when no Gemini API key is configured
 *   (ensuring deterministic zero-cost CI and seamless fallback to lexical search).
 */
export async function generateGeminiEmbedding(params: {
  text: string;
  taskType?: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";
  apiKey?: string | null;
}): Promise<number[] | null> {
  if (process.env.NODE_ENV === "test") return null;

  const env = getEnv();
  const key =
    params.apiKey?.trim() || getEnvApiKeyForProvider("gemini", env)?.trim();
  if (!key) return null;

  const cleanText = params.text.trim().slice(0, 4000);
  if (!cleanText) return null;

  for (const model of GEMINI_EMBEDDING_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify({
          model: `models/${model}`,
          content: {
            parts: [{ text: cleanText }],
          },
          taskType: params.taskType ?? "RETRIEVAL_DOCUMENT",
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (res.ok) {
        const json = (await res.json()) as {
          embedding?: { values?: number[] };
        };
        const values = json.embedding?.values;
        if (Array.isArray(values) && values.length > 0) {
          return values;
        }
      }

      if (res.status === 404) {
        continue; // try next fallback embedding model
      }
      return null;
    } catch (err) {
      logger.warn("Gemini embedding generation failed (falling back to lexical)", {
        model,
        err,
      });
      return null;
    }
  }

  return null;
}

/**
 * Batch-generates embeddings for chunks with bounded concurrency (4 at a time)
 * to respect rate limits while keeping ingestion fast.
 */
export async function generateChunkEmbeddingsBatch(
  texts: readonly string[],
): Promise<Array<number[] | null>> {
  if (process.env.NODE_ENV === "test" || texts.length === 0) {
    return texts.map(() => null);
  }
  const env = getEnv();
  const key = getEnvApiKeyForProvider("gemini", env)?.trim();
  if (!key) {
    return texts.map(() => null);
  }

  const results: Array<number[] | null> = new Array(texts.length).fill(null);
  const concurrency = 4;
  for (let i = 0; i < texts.length; i += concurrency) {
    const slice = texts.slice(i, i + concurrency);
    const vectors = await Promise.all(
      slice.map((t) =>
        generateGeminiEmbedding({
          text: t,
          taskType: "RETRIEVAL_DOCUMENT",
          apiKey: key,
        }),
      ),
    );
    for (let j = 0; j < vectors.length; j++) {
      results[i + j] = vectors[j] ?? null;
    }
  }
  return results;
}
