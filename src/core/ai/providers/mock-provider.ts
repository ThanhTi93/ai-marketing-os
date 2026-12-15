import "server-only";
import {
  AIProviderError,
  type AIGenerateRequest,
  type AIGenerateResponse,
  type AIModelProvider,
  type AIToolCall,
} from "../types";

export interface MockProviderBehavior {
  failWithError?: { message: string; retryable?: boolean; statusCode?: number };
  delayMs?: number;
  overrideRawText?: string;
  overrideUsage?: { promptTokens: number; completionTokens: number };
  emitToolCalls?: AIToolCall[];
}

function estimateTokens(text: string): number {
  return Math.max(12, Math.ceil(text.length / 4));
}

function extractPromptSnippet(userPrompt: string): string {
  const inputMatch =
    /<untrusted_(?:user_)?input>([\s\S]*?)<\/untrusted_(?:user_)?input>/i.exec(
      userPrompt,
    );
  const candidate = (inputMatch ? inputMatch[1] : userPrompt) ?? "";
  try {
    const parsed = JSON.parse(candidate.trim()) as Record<string, unknown>;
    const preferred =
      parsed.prompt ?? parsed.topic ?? parsed.seedKeyword ?? parsed.title;
    if (typeof preferred === "string" && preferred.trim().length > 0) {
      return preferred.trim().replace(/\s+/g, " ").slice(0, 140);
    }
  } catch {
    // Not JSON — fall back to stripped plain text
  }
  return candidate
    .replace(/<\/?untrusted_[^>]+>/g, "")
    .replace(/<\/?workspace_business_profile>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function buildDeterministicPayload(
  request: AIGenerateRequest,
): Record<string, unknown> {
  const schemaKey = request.metadata?.outputSchemaKey ?? "general_marketing_v1";
  const promptVersion = request.metadata?.promptVersion ?? 1;
  const toolSummary =
    request.toolResults && request.toolResults.length > 0
      ? ` (đã tích hợp kết quả từ ${request.toolResults.map((r) => r.name).join(", ")})`
      : "";
  const cleanSnippet = extractPromptSnippet(request.userPrompt);

  switch (schemaKey) {
    case "research_report_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Tổng hợp nghiên cứu dựa trên Hồ sơ doanh nghiệp & Kho tri thức${toolSummary}.`,
        topic: `Nghiên cứu thị trường: ${cleanSnippet.slice(0, 80)}`,
        insights: [
          {
            finding:
              "Khách hàng mục tiêu ưu tiên giải pháp minh bạch chi phí và chứng minh ROI rõ ràng.",
            evidence:
              "Tổng hợp từ ngữ cảnh doanh nghiệp cung cấp (MockAIProvider — chưa truy vấn nguồn web trực tiếp).",
            brandRelevanceScore: 88,
          },
        ],
        unmetNeeds: [
          "Thiếu quy trình triển khai rõ ràng theo từng giai đoạn giúp giảm rủi ro đầu tư.",
        ],
        sources: [
          {
            title: "Kho tri thức nội bộ Workspace",
            reference: "workspace://knowledge-base",
            verified: false,
          },
        ],
        limitations: [
          "Đang chạy ở chế độ MockAIProvider ($0). Không tạo số liệu thị trường hay xu hướng thời gian thực giả.",
        ],
      };

    case "idea_batch_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Đề xuất danh sách ý tưởng chống trùng lặp kèm Hook & CTA${toolSummary}.`,
        ideas: [
          {
            title: "3 sai lầm tốn ngân sách marketing nhưng không tạo ra khách hàng tiềm năng",
            channel: "facebook",
            targetPersona: "Chủ doanh nghiệp SME",
            hook: "Chi hàng chục triệu mỗi tháng nhưng inbox vẫn vắng khách thật?",
            cta: "Bình luận 'CHECKLIST' để nhận bộ đánh giá phễu chuyển đổi miễn phí.",
            score: 91,
            rationale: "Đánh thẳng vào nỗi đau ROI và lọc đúng khách hàng có nhu cầu thực.",
          },
          {
            title: "Checklist 5 bước chuẩn hóa quy trình tư vấn tăng gấp đôi tỷ lệ chốt đơn",
            channel: "website",
            targetPersona: "Trưởng phòng Kinh doanh / Marketing",
            hook: "Có nhiều lead nhưng không chốt được thường không phải do sản phẩm.",
            cta: "Tải mẫu checklist chi tiết và đăng ký tư vấn 1-1.",
            score: 88,
            rationale: "Tối ưu tìm kiếm SEO commercial intent và thu thập lead chất lượng.",
          },
          {
            title: "Kịch bản 45 giây bóc tách sự thật về tự động hóa AI Marketing",
            channel: "tiktok",
            targetPersona: "Founder & Marketer hiện đại",
            hook: "Đừng dùng AI chỉ để viết thêm 100 bài viết không ai đọc!",
            cta: "Nhắn tin để xem demo quy trình AI Marketing có kiểm duyệt.",
            score: 86,
            rationale: "Hook phản biện mạnh, dễ giữ chân 3 giây đầu trên TikTok.",
          },
        ],
        topSelectedTitles: [
          "3 sai lầm tốn ngân sách marketing nhưng không tạo ra khách hàng tiềm năng",
          "Checklist 5 bước chuẩn hóa quy trình tư vấn tăng gấp đôi tỷ lệ chốt đơn",
          "Kịch bản 45 giây bóc tách sự thật về tự động hóa AI Marketing",
        ],
        deduplicationNote:
          "Đã đối chiếu ngữ cảnh lịch sử trong phiên thử nghiệm Mock và tách biệt 3 góc tiếp cận khác nhau.",
      };

    case "content_draft_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Soạn bản nháp nội dung theo Brand Voice & ngữ cảnh cung cấp${toolSummary}.`,
        title: `Bản nháp Marketing (Prompt v${promptVersion})`,
        channel: "facebook",
        hook: "Bạn đang tốn ngân sách quảng cáo nhưng tỷ lệ chuyển đổi vẫn dậm chân tại chỗ?",
        body: `Nội dung được xây dựng dựa trên yêu cầu: "${cleanSnippet}". Tập trung vào giá trị thực tế cho khách hàng mục tiêu, bám sát Hồ sơ doanh nghiệp và Kho tri thức thay vì chỉ chạy theo lượt xem.${toolSummary}`,
        cta: "Nhắn tin ngay để nhận checklist tối ưu phễu chuyển đổi miễn phí.",
        hashtags: ["#AIMarketingOS", "#TangTruongBenVung", "#ChuyenDoiKhachHang"],
        assumptions: [
          "Dữ liệu chạy từ MockAIProvider để kiểm thử luồng mà không phát sinh chi phí API.",
        ],
      };

    case "seo_brief_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Xây dựng SEO Content Brief chuẩn Search Intent không nhồi nhét từ khóa${toolSummary}.`,
        primaryKeyword: "tối ưu phễu chuyển đổi marketing b2b",
        searchIntent: "commercial",
        secondaryKeywords: [
          "cách tạo khách hàng tiềm năng chất lượng",
          "quy trình content marketing chuyển đổi",
          "tự động hóa marketing cho doanh nghiệp",
        ],
        topicCluster: "Tăng trưởng & Chuyển đổi Khách hàng Tiềm năng",
        metaTitle: "Tối ưu phễu chuyển đổi Marketing B2B: Quy trình 5 bước thực tế",
        metaDescription:
          "Hướng dẫn chuẩn hóa phễu chuyển đổi marketing B2B tập trung chất lượng khách hàng tiềm năng, kèm checklist áp dụng ngay cho doanh nghiệp SME.",
        slug: "toi-uu-pheu-chuyen-doi-marketing-b2b",
        headingStructure: [
          "H1: Tối ưu phễu chuyển đổi Marketing B2B theo dữ liệu thực tế",
          "H2: Vì sao nhiều nội dung nhưng vẫn ít khách hàng tiềm năng?",
          "H2: 5 bước chuẩn hóa từ nghiên cứu đến chuyển đổi",
          "H2: Checklist kiểm định chất lượng nội dung trước khi xuất bản",
        ],
        internalLinkSuggestions: [
          "Liên kết tới trang giải pháp/dịch vụ chính của doanh nghiệp",
          "Liên kết tới bài viết hướng dẫn xây dựng Customer Persona",
        ],
        technicalRecommendations: [
          "Thêm Schema FAQPage cho mục câu hỏi thường gặp cuối bài.",
          "Đảm bảo ảnh minh họa có thẻ alt mô tả tự nhiên và dung lượng < 150KB.",
        ],
      };

    case "video_script_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Soạn kịch bản video ngắn dạng SCRIPT_ONLY kèm hook 3 giây và shot list${toolSummary}.`,
        assetStatus: "SCRIPT_ONLY",
        title: "Ngừng sản xuất nội dung đại trà — hãy tối ưu chuyển đổi!",
        hookFirst3Seconds:
          "Đăng 30 bài mỗi tháng nhưng doanh thu vẫn đứng yên? Đây là lý do!",
        storyboard: [
          {
            sceneNumber: 1,
            durationSec: 4,
            visualShot: "Cận mặt người nói, ánh sáng rõ, biểu cảm dứt khoát",
            dialogue:
              "Đăng 30 bài mỗi tháng nhưng doanh thu vẫn đứng yên? Lý do nằm ở việc bạn đang thiếu bộ lọc chất lượng.",
            onScreenText: "30 bài/tháng nhưng 0 đơn?",
          },
          {
            sceneNumber: 2,
            durationSec: 12,
            visualShot: "Quay màn hình quy trình 3 bước rõ ràng",
            dialogue:
              "Thay vì viết tràn lan, hãy bắt đầu từ đúng nỗi đau khách hàng, đối chiếu thông tin sản phẩm chuẩn và phản biện trước khi đăng.",
            onScreenText: "Đúng nỗi đau -> Đúng dữ liệu -> Có phản biện",
          },
          {
            sceneNumber: 3,
            durationSec: 6,
            visualShot: "Trung cảnh người nói mỉm cười, chỉ hướng nút inbox",
            dialogue:
              "Nhắn tin ngay để nhận bộ tiêu chí 100 điểm chấm chất lượng bài viết marketing.",
            onScreenText: "Nhắn tin nhận Checklist 100 điểm",
          },
        ],
        caption:
          "Chất lượng khách hàng tiềm năng luôn quan trọng hơn số lượng bài đăng. Lưu lại để áp dụng cho tuần tới!",
        hashtags: ["#TikTokMarketing", "#AIMarketingOS", "#ChuyenDoiKhachHang"],
        cta: "Nhắn tin ngay hoặc xem link ở bio để nhận checklist miễn phí.",
      };

    case "crm_guidance_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Đánh giá nhu cầu khách hàng và đề xuất phản hồi chuẩn chính sách${toolSummary}.`,
        leadScore: 82,
        qualificationTier: "WARM",
        identifiedNeeds: [
          "Muốn tối ưu quy trình tạo khách hàng tiềm năng ổn định",
          "Cần lộ trình triển khai rõ ràng và minh bạch chi phí",
        ],
        suggestedReply:
          "Cảm ơn anh/chị đã quan tâm! Để tư vấn phương án sát nhất với đội ngũ hiện tại, anh/chị có thể chia sẻ thêm kênh marketing chính mình đang triển khai và mục tiêu lead mỗi tháng không ạ?",
        objectionHandlers: [
          "Nếu khách lo chi phí: Nhấn mạnh triển khai theo từng giai đoạn đo được ROI thực tế.",
        ],
        nextSteps: [
          "Xác nhận ngân sách và thời điểm dự kiến triển khai.",
          "Gửi tài liệu giới thiệu phù hợp từ Kho tri thức doanh nghiệp.",
        ],
        requiresHumanHandoff: true,
        handoffReason:
          "Cần chuyên viên Sales xác nhận báo giá chi tiết theo quy mô thực tế của khách hàng.",
      };

    case "content_critique_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Phản biện cấu trúc nội dung, đánh giá hook, bằng chứng và CTA${toolSummary}.`,
        totalScore: 86,
        verdict: "PASS",
        hasCriticalViolation: false,
        strengths: [
          "Hook đánh thẳng vào nỗi đau ngân sách và chuyển đổi.",
          "CTA rõ ràng, tập trung tạo khách hàng tiềm năng.",
        ],
        issues: [
          {
            severity: "low",
            description:
              "Có thể bổ sung thêm ví dụ sản phẩm cụ thể từ Kho tri thức doanh nghiệp.",
            suggestion:
              "Chèn 1 dẫn chứng thực tế về gói dịch vụ hoặc chính sách bảo hành đã xác thực.",
          },
        ],
      };

    case "analytics_report_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Phân tích hiệu quả dựa trên dữ liệu được cung cấp${toolSummary}.`,
        period: "daily",
        keyFindings: [
          "Nội dung tập trung giải quyết nỗi đau cụ thể có tỷ lệ chuyển đổi cao hơn nội dung giới thiệu chung chung.",
          "Chế độ MockAIProvider không tự bịa số liệu lượt xem hoặc doanh thu từ nền tảng chưa kết nối.",
        ],
        rootCauses: [
          "Cần gắn đủ dữ liệu chuyển đổi thực tế (Phase 6–8) để so sánh chính xác CPA theo từng kênh.",
        ],
        growthExperiments: [
          {
            hypothesis:
              "Thử nghiệm 2 biến thể Hook dạng câu hỏi nỗi đau vs số liệu kiểm chứng giúp tăng tỷ lệ inbox.",
            metricToTrack: "Tỷ lệ click CTA & số lead đạt chuẩn (Qualified Leads)",
            nextAction: "Chạy A/B 2 phiên bản nội dung trong 7 ngày trên cùng tệp khách hàng.",
          },
        ],
        nextCyclePriorities: [
          "Ưu tiên 3 chủ đề có ý định mua hàng cao nhất cho ngày kế tiếp.",
          "Rà soát các câu hỏi khách hàng thường hỏi để bổ sung vào Kho tri thức.",
        ],
      };

    case "visual_brief_v1":
      return {
        decisionSummary: `[Mock v${promptVersion}] Thiết kế concept hình ảnh chuẩn visual_brief_v1 kèm bảng màu HEX và prompt tiếng Anh${toolSummary}.`,
        summary: `Concept hình ảnh đồng bộ thương hiệu cho: ${cleanSnippet.slice(0, 100)}`,
        keyPoints: [
          "Tỷ lệ khung hình 16:9 chuẩn banner Website / Social.",
          "Bảng màu tương phản cao, chữ rõ trên màn hình di động.",
        ],
        visualSpec: {
          aspectRatio: "16:9",
          colorPaletteHex: ["#0F172A", "#38BDF8", "#F59E0B"],
          layoutComposition: "Bố cục quy tắc 1/3, chủ thể bên phải, vùng an toàn bên trái cho chữ.",
          focalPoint: "Chủ thể sắc nét ở trung tâm với ánh sáng điện ảnh.",
          onImageText: "Giải Pháp Tăng Trưởng Bền Vững",
          imageGenPromptEn:
            "Cinematic editorial brand visual in modern studio lighting, deep navy and cyan palette, clean composition, ultra-sharp details, no text, no watermark.",
          negativePrompt: "text, letters, watermark, blurry, low quality",
        },
        recommendedActions: [
          {
            priority: "high",
            action: "Dùng imageGenPromptEn để sinh ảnh chuẩn 16:9 và xuất sang WebP.",
            expectedOutcome: "Tăng CTR và đồng nhất nhận diện thương hiệu.",
          },
        ],
        confidence: 0.9,
      };

    default:
      return {
        decisionSummary: `[Mock v${promptVersion}] Hoàn tất phân tích yêu cầu marketing có cấu trúc từ MockAIProvider${toolSummary}.`,
        summary: `Phản hồi thử nghiệm có cấu trúc (Prompt v${promptVersion}) cho yêu cầu: "${cleanSnippet}"${toolSummary}.`,
        keyPoints: [
          "Tập trung vào khách hàng tiềm năng chất lượng và tăng trưởng doanh thu thực tế.",
          "Đầu ra đã được xác thực theo Zod Structured Output Schema.",
          "Không lộ chain-of-thought nội bộ; chỉ ghi tóm tắt quyết định và bước thực thi.",
        ],
        recommendedActions: [
          {
            priority: "high",
            action:
              "Kiểm chứng thông điệp với Hồ sơ doanh nghiệp & Kho tri thức trước khi xuất bản.",
            expectedOutcome:
              "Đảm bảo chính xác thông tin sản phẩm, giá bán và giọng văn thương hiệu.",
          },
          {
            priority: "medium",
            action:
              "So sánh hiệu quả giữa 2 phiên bản System Prompt trong Agent Playground.",
            expectedOutcome:
              "Chọn phiên bản prompt có độ rõ ràng và chuyển đổi cao hơn.",
          },
        ],
        confidence: 0.85,
      };
  }
}

export class MockAIProvider implements AIModelProvider {
  public readonly name = "mock" as const;

  constructor(private readonly behavior: MockProviderBehavior = {}) {}

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    if (request.signal?.aborted) {
      throw new AIProviderError({
        provider: "mock",
        message: "Execution aborted before generation.",
        retryable: false,
      });
    }

    if (this.behavior.delayMs && this.behavior.delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.behavior.delayMs);
        request.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(
              new AIProviderError({
                provider: "mock",
                message:
                  "Mock provider execution aborted due to timeout/cancellation.",
                retryable: false,
              }),
            );
          },
          { once: true },
        );
      });
    }

    if (this.behavior.failWithError) {
      throw new AIProviderError({
        provider: "mock",
        message: this.behavior.failWithError.message,
        statusCode: this.behavior.failWithError.statusCode ?? 503,
        retryable: this.behavior.failWithError.retryable ?? false,
      });
    }

    const hasToolResults =
      Array.isArray(request.toolResults) && request.toolResults.length > 0;
    const shouldEmitToolCalls =
      !hasToolResults &&
      Array.isArray(this.behavior.emitToolCalls) &&
      this.behavior.emitToolCalls.length > 0;

    if (shouldEmitToolCalls) {
      const promptTokens =
        this.behavior.overrideUsage?.promptTokens ??
        estimateTokens(request.systemPrompt + request.userPrompt);
      const completionTokens =
        this.behavior.overrideUsage?.completionTokens ?? 24;
      return {
        provider: "mock",
        modelName: request.modelName || "mock-marketing-v1",
        rawText: "",
        toolCalls: this.behavior.emitToolCalls!,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
        },
        finishReason: "tool_calls",
      };
    }

    const rawText =
      this.behavior.overrideRawText ??
      JSON.stringify(buildDeterministicPayload(request), null, 2);

    const promptTokens =
      this.behavior.overrideUsage?.promptTokens ??
      estimateTokens(request.systemPrompt + request.userPrompt);
    const completionTokens =
      this.behavior.overrideUsage?.completionTokens ?? estimateTokens(rawText);

    return {
      provider: "mock",
      modelName: request.modelName || "mock-marketing-v1",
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
