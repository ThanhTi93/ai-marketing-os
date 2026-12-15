import "server-only";
import { z } from "zod";
import { createAIModelProvider } from "@/core/ai/provider-registry";
import { decryptSecret } from "@/core/security/encryption";
import { getEnv } from "@/lib/env";
import { AgentRepository } from "@/modules/agents/repository";

const verdictItemSchema = z.object({
  title: z.string().min(1),
  verified: z.boolean(),
  reason: z.string().optional().default(""),
});

const factCheckResponseSchema = z.object({
  verdicts: z.array(verdictItemSchema),
});

export type FactCheckVerdict = z.infer<typeof verdictItemSchema>;

/**
 * Pure parser for Google-Search-grounded fact-check JSON output
 * (handles markdown code fences or prose wrapping the JSON block).
 */
export function parseFactCheckVerdicts(rawText: string): FactCheckVerdict[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) return [];

  try {
    const parsedJson = JSON.parse(
      candidate.slice(firstBrace, lastBrace + 1),
    ) as unknown;
    const validated = factCheckResponseSchema.safeParse(parsedJson);
    if (validated.success) {
      return validated.data.verdicts;
    }
  } catch {
    // Ignore malformed JSON
  }
  return [];
}

async function resolveWorkspaceGeminiSearchClients(workspaceId: string) {
  if (process.env.NODE_ENV === "test") return [];
  try {
    const repo = new AgentRepository();
    const pool = await repo.findProvidersWithSecrets(workspaceId, "gemini");
    const clients: Array<{
      provider: ReturnType<typeof createAIModelProvider>;
      modelName: string;
    }> = [];
    for (const cfg of pool) {
      if (cfg.status !== "active" || !cfg.encryptedApiKey) continue;
      try {
        const apiKey = decryptSecret(
          cfg.encryptedApiKey,
          getEnv().ENCRYPTION_MASTER_KEY,
        );
        if (!apiKey) continue;
        clients.push({
          provider: createAIModelProvider({
            provider: "gemini",
            apiKey,
            baseUrl: cfg.baseUrl,
          }),
          // Always prefer fast, high-quota Flash for Google Search Grounding (preserves Pro quota)
          modelName: "gemini-2.5-flash",
        });
      } catch {
        continue;
      }
    }
    return clients;
  } catch {
    return [];
  }
}

/**
 * Pre-generation live Google Search Grounding for non-blog catalog tables.
 * Grounds AI Idea Generator / Writer on real, verified entities before brainstorming.
 */
export async function researchVerifiedCatalogEntities(params: {
  workspaceId: string;
  collection: string;
  command: string;
  schemaSummary?: string;
}): Promise<{ verifiedBrief: string; usedGoogleSearch: boolean } | null> {
  const clients = await resolveWorkspaceGeminiSearchClients(params.workspaceId);
  if (clients.length === 0) return null;

  for (const client of clients) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22_000);
    try {
      const res = await client.provider.generate({
        modelName: client.modelName,
        enableGoogleSearch: true,
        temperature: 0.1,
        maxOutputTokens: 1400,
        signal: controller.signal,
        systemPrompt: [
          "Bạn là chuyên gia kiểm chứng dữ liệu thực tế (Fact Researcher) có quyền dùng Google Search.",
          "Nhiệm vụ: Tra cứu Google thực tế để cung cấp danh sách thực thể CÓ THẬT 100%, ĐÚNG YÊU CẦU (đúng giới tính, đúng tác phẩm/thương hiệu/danh mục, đúng tên gốc nếu có) phục vụ thêm mới vào bảng dữ liệu Website.",
          "TUYỆT ĐỐI KHÔNG bịa đặt bất kỳ cái tên nào không xác thực được trên Google. Nếu không chắc chắn, bỏ qua.",
          "Trả về ngắn gọn bằng tiếng Việt (tối đa 12 dòng), mỗi dòng ghi rõ: Tên chính xác | Tên gốc (nếu có) | Thuộc tác phẩm/danh mục nào | Vai trò/giới tính xác thực.",
        ].join("\n"),
        userPrompt: [
          `Bảng dữ liệu Website cần thêm: "${params.collection}"`,
          `Yêu cầu gốc của người dùng: "${params.command}"`,
          params.schemaSummary
            ? `Thông tin bảng hiện có (để tránh trùng và khớp đúng tên phim/danh mục):\n${params.schemaSummary.slice(0, 1800)}`
            : "",
          "Hãy dùng Google Search tra cứu và liệt kê 6–8 thực thể CÓ THẬT, KHỚP CHÍNH XÁC MỌI ĐIỀU KIỆN trong yêu cầu của người dùng và CHƯA có trong danh sách đã tồn tại.",
        ]
          .filter(Boolean)
          .join("\n\n"),
      });

      const text = res.rawText.trim();
      if (text && text.length >= 20) {
        return {
          verifiedBrief: `[DỮ LIỆU ĐÃ KIỂM CHỨNG QUA GOOGLE SEARCH — BẮT BUỘC ƯU TIÊN CHỌN TỪ ĐÂY]\n${text.slice(0, 2000)}`,
          usedGoogleSearch: true,
        };
      }
    } catch {
      // Try next key in pool
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Post-generation live Google Search Fact-Check Gate.
 * Verifies every candidate entity before saving into Idea Center:
 * rejects hallucinated entities, wrong gender, wrong movie/work, or constraint violations.
 */
export async function factCheckCatalogCandidates<
  T extends { title: string; hook?: string; rationale?: string },
>(params: {
  workspaceId: string;
  collection: string;
  command: string;
  candidates: T[];
}): Promise<{
  kept: T[];
  rejected: Array<{ title: string; reason: string }>;
  usedGoogleSearch: boolean;
}> {
  if (params.candidates.length === 0) {
    return { kept: [], rejected: [], usedGoogleSearch: false };
  }

  const clients = await resolveWorkspaceGeminiSearchClients(params.workspaceId);
  if (clients.length === 0) {
    return { kept: params.candidates, rejected: [], usedGoogleSearch: false };
  }

  const candidateLines = params.candidates
    .map(
      (c, idx) =>
        `${idx + 1}. Title: "${c.title}" | Mô tả: "${(c.hook || c.rationale || "").slice(0, 180)}"`,
    )
    .join("\n");

  for (const client of clients) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22_000);
    try {
      const res = await client.provider.generate({
        modelName: client.modelName,
        enableGoogleSearch: true,
        temperature: 0.05,
        maxOutputTokens: 1200,
        signal: controller.signal,
        systemPrompt: [
          "Bạn là chuyên gia Fact-Checker cực kỳ nghiêm khắc có quyền dùng Google Search.",
          "Nhiệm vụ: Kiểm chứng từng ứng viên trước khi lưu vào hệ thống Website.",
          "Đánh verified=false NGAY LẬP TỨC nếu ứng viên vi phạm bất kỳ điều nào sau:",
          "1. Thực thể KHÔNG TỒN TẠI trong nguyên tác / thực tế (tên bịa đặt, hallucination).",
          "2. Sai thuộc tính quan trọng người dùng yêu cầu (VD: người dùng yêu cầu 'nhân vật nữ' nhưng nhân vật thực tế là NAM; hoặc sai bộ phim/tác phẩm/thương hiệu).",
          "3. Gán nhầm tác phẩm / danh mục so với thực tế.",
          'CHỈ trả về đúng 1 khối JSON hợp lệ theo cấu trúc: {"verdicts":[{"title":"<giữ nguyên y hệt Title đầu vào>","verified":true|false,"reason":"<lý do ngắn gọn bằng tiếng Việt>"}]}',
        ].join("\n"),
        userPrompt: [
          `Bảng dữ liệu Website: "${params.collection}"`,
          `Yêu cầu gốc của người dùng (phải thỏa mãn MỌI điều kiện): "${params.command}"`,
          `Danh sách ứng viên cần kiểm chứng qua Google Search:\n${candidateLines}`,
          "Hãy dùng Google Search kiểm chứng kỹ từng mục và trả về JSON verdicts.",
        ].join("\n\n"),
      });

      const verdicts = parseFactCheckVerdicts(res.rawText);
      if (verdicts.length === 0) {
        return { kept: params.candidates, rejected: [], usedGoogleSearch: true };
      }

      const norm = (s: string) =>
        s
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/đ/g, "d")
          .trim();

      const verdictMap = new Map<string, FactCheckVerdict>();
      for (const v of verdicts) {
        verdictMap.set(norm(v.title), v);
      }

      const kept: T[] = [];
      const rejected: Array<{ title: string; reason: string }> = [];

      for (const item of params.candidates) {
        const v = verdictMap.get(norm(item.title));
        if (v && v.verified === false) {
          rejected.push({
            title: item.title,
            reason: v.reason || "Không đạt kiểm chứng thực tế qua Google Search.",
          });
        } else {
          kept.push(item);
        }
      }

      return { kept, rejected, usedGoogleSearch: true };
    } catch {
      // Try next key in pool
    } finally {
      clearTimeout(timer);
    }
  }
  return { kept: params.candidates, rejected: [], usedGoogleSearch: false };
}
