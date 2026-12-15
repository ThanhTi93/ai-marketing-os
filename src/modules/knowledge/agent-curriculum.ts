import "server-only";

export interface AgentCurriculumBlueprint {
  specialtyLabel: string;
  upgradeGoal: string;
  /** Distinct daily-rotating query templates. `{sector}` is replaced with workspace industry. */
  topicTemplates: readonly string[];
}

const DEFAULT_SECTOR = "kinh doanh sản phẩm, dịch vụ và tiếp thị số";

const AGENT_CURRICULUM_MAP: Record<string, AgentCurriculumBlueprint> = {
  "marketing-director": {
    specialtyLabel: "Chiến lược tăng trưởng & Phân bổ nguồn lực Marketing",
    upgradeGoal:
      "Nâng cấp khả năng lập kế hoạch đa kênh, tối ưu ngân sách và chỉ đạo chiến dịch chuyển đổi cao.",
    topicTemplates: [
      "chiến lược tăng trưởng marketing đa kênh tối ưu ROI {sector}",
      "xu hướng phân bổ ngân sách marketing số hiệu quả {sector}",
      "mô hình phễu chuyển đổi khách hàng bền vững {sector}",
    ],
  },
  "market-researcher": {
    specialtyLabel: "Nghiên cứu thị trường, đối thủ & Insight khách hàng",
    upgradeGoal:
      "Cập nhật biến động thị trường, nhu cầu tuyển dụng/khách hàng và khoảng trống cạnh tranh.",
    topicTemplates: [
      "báo cáo nhu cầu thị trường và hành vi khách hàng {sector}",
      "phân tích xu hướng cạnh tranh và dịch chuyển thị trường {sector}",
      "nỗi đau và rào cản quyết định mua của khách hàng {sector}",
    ],
  },
  "trend-hunter": {
    specialtyLabel: "Săn tìm xu hướng Viral & Chủ đề nóng mạng xã hội",
    upgradeGoal:
      "Phát hiện sớm các chủ đề đang được quan tâm để bắt trend kịp thời và đúng tệp khách hàng.",
    topicTemplates: [
      "xu hướng mạng xã hội Việt Nam đang viral tuần này",
      "chủ đề nóng được giới trẻ quan tâm về công nghệ và {sector}",
      "trào lưu nội dung mới nổi Facebook TikTok Việt Nam",
    ],
  },
  "idea-generator": {
    specialtyLabel: "Sáng tạo ý tưởng nội dung & Định dạng thu hút",
    upgradeGoal:
      "Đa dạng hóa góc tiếp cận, tránh trùng lặp chủ đề và tăng tỷ lệ tương tác tự nhiên.",
    topicTemplates: [
      "ý tưởng content marketing sáng tạo tăng tương tác {sector}",
      "công thức storytelling và góc nhìn nội dung thu hút {sector}",
      "định dạng nội dung giáo dục và chia sẻ giá trị hiệu quả {sector}",
    ],
  },
  "content-writer": {
    specialtyLabel: "Kỹ thuật viết bài chuyên sâu & Storytelling",
    upgradeGoal:
      "Viết bài mạch lạc, giàu giá trị thực tiễn, giữ chân người đọc và thể hiện chuyên môn thương hiệu.",
    topicTemplates: [
      "kỹ thuật viết bài storytelling giữ chân người đọc {sector}",
      "cấu trúc bài viết chia sẻ kiến thức tạo niềm tin {sector}",
      "cách viết content giáo dục thị trường không gây nhàm chán",
    ],
  },
  "seo-specialist": {
    specialtyLabel: "Thuật toán Google Search, SEO E-E-A-T & AI Overview",
    upgradeGoal:
      "Cập nhật thay đổi tìm kiếm Google để tối ưu thứ hạng từ khóa và lưu lượng truy cập tự nhiên.",
    topicTemplates: [
      "cập nhật thuật toán Google Search SEO E-E-A-T mới nhất",
      "tối ưu bài viết lên Google AI Overview và tìm kiếm ngữ nghĩa",
      "chiến lược SEO từ khóa chuyển đổi cao cho {sector}",
    ],
  },
  copywriter: {
    specialtyLabel: "Copywriting chuyển đổi, Hook tiêu đề & Tâm lý học bán hàng",
    upgradeGoal:
      "Viết tiêu đề sắc bén, lời kêu gọi hành động (CTA) thuyết phục và tăng tỷ lệ nhấp/đăng ký.",
    topicTemplates: [
      "công thức viết tiêu đề hook tăng tỷ lệ click và chuyển đổi",
      "tâm lý học hành vi trong copywriting bán hàng {sector}",
      "kỹ thuật viết lời kêu gọi hành động CTA tăng tỷ lệ đăng ký",
    ],
  },
  "video-creator": {
    specialtyLabel: "Kịch bản Video ngắn 9:16, Hook 3 giây & Dựng cảnh",
    upgradeGoal:
      "Nâng tỷ lệ xem hết video (watch-time), tối ưu kịch bản phân cảnh và lời thoại tự nhiên.",
    topicTemplates: [
      "kỹ thuật viết hook 3 giây đầu giữ chân người xem video ngắn",
      "cấu trúc kịch bản video dọc 9:16 giáo dục và bán hàng {sector}",
      "mẹo dựng cảnh và nhịp điệu video ngắn tăng tỷ lệ xem hết",
    ],
  },
  "facebook-manager": {
    specialtyLabel: "Thuật toán Fanpage Facebook, Reels & Cộng đồng",
    upgradeGoal:
      "Tăng tiếp cận tự nhiên (organic reach), bình luận chất lượng và lượng tin nhắn về Fanpage.",
    topicTemplates: [
      "thuật toán phân phối Facebook Fanpage tăng tương tác tự nhiên mới nhất",
      "định dạng bài viết và Reels Facebook kéo tin nhắn hiệu quả {sector}",
      "chiến lược xây dựng cộng đồng Facebook giữ chân khách hàng {sector}",
    ],
  },
  "tiktok-manager": {
    specialtyLabel: "Thuật toán TikTok FYP, Xu hướng âm thanh & Tăng view",
    upgradeGoal:
      "Tối ưu phân phối kênh TikTok, bắt nhịp định dạng video ngắn và chuyển đổi người xem sang inbox.",
    topicTemplates: [
      "thuật toán TikTok đề xuất xu hướng tăng view tự nhiên mới nhất",
      "chiến lược xây kênh TikTok chia sẻ kiến thức chuyển đổi {sector}",
      "xu hướng định dạng video TikTok thu hút tương tác tại Việt Nam",
    ],
  },
  "website-manager": {
    specialtyLabel: "Tối ưu Landing Page, Trải nghiệm UX & Chuyển đổi Web",
    upgradeGoal:
      "Nâng tỷ lệ khách truy cập website để lại thông tin tư vấn và cải thiện trải nghiệm đọc bài.",
    topicTemplates: [
      "tối ưu landing page tăng tỷ lệ chuyển đổi đăng ký {sector}",
      "xu hướng thiết kế UX website tăng thời gian ở lại trang",
      "cách tối ưu luồng đăng ký tư vấn & đặt hàng trên website {sector}",
    ],
  },
  "lead-generation": {
    specialtyLabel: "Thu hút Lead chất lượng, Lead Magnet & Phễu đăng ký",
    upgradeGoal:
      "Tăng số lượng khách hàng tiềm năng đúng tệp và giảm chi phí trên mỗi lead (CPL).",
    topicTemplates: [
      "chiến lược tạo lead magnet thu hút khách hàng tiềm năng {sector}",
      "cách lọc và nâng cao chất lượng lead từ mạng xã hội {sector}",
      "xu hướng phễu thu thập khách hàng tiềm năng chi phí thấp",
    ],
  },
  "sales-assistant": {
    specialtyLabel: "Kịch bản tư vấn Messenger/Zalo & Xử lý từ chối chốt đơn",
    upgradeGoal:
      "Cải thiện kỹ năng khai thác nhu cầu, giải đáp băn khoăn về giá/chính sách và tăng tỷ lệ chốt đơn.",
    topicTemplates: [
      "kỹ năng tư vấn bán hàng qua tin nhắn Messenger Zalo tăng tỷ lệ chốt",
      "cách xử lý từ chối về giá và thời gian khi tư vấn {sector}",
      "quy trình follow up khách hàng chưa chốt hiệu quả không gây phiền",
    ],
  },
  "customer-care": {
    specialtyLabel: "Chăm sóc khách hàng, Giữ chân & Xử lý phản hồi",
    upgradeGoal:
      "Nâng mức độ hài lòng sau bán, xử lý khiếu nại tinh tế và tăng tỷ lệ giới thiệu khách mới.",
    topicTemplates: [
      "kỹ năng chăm sóc khách hàng tăng tỷ lệ quay lại và giới thiệu",
      "nghệ thuật xử lý phản hồi tiêu cực và khiếu nại chuyên nghiệp",
      "trải nghiệm khách hàng xuất sắc trong ngành {sector}",
    ],
  },
  "content-critic": {
    specialtyLabel: "Phản biện nội dung, Loại bỏ văn mẫu & Nâng chuẩn sắc bén",
    upgradeGoal:
      "Phát hiện sớm lỗi viết chung chung, thiếu bằng chứng và đề xuất chỉnh sửa nâng tầm bài viết.",
    topicTemplates: [
      "tiêu chuẩn biên tập nội dung marketing chuyên sâu tránh viết sáo rỗng",
      "cách đánh giá độ thuyết phục và tính chân thực của nội dung số",
      "lỗi phổ biến khiến bài viết marketing giảm tỷ lệ chuyển đổi",
    ],
  },
  "quality-assurance": {
    specialtyLabel: "Chính sách nền tảng Facebook/TikTok/Google & Tuân thủ",
    upgradeGoal:
      "Bảo vệ tài khoản khỏi vi phạm chính sách quảng cáo, từ ngữ cấm và giữ chuẩn mực thương hiệu.",
    topicTemplates: [
      "cập nhật chính sách quảng cáo và nội dung Facebook TikTok mới nhất",
      "danh sách từ ngữ hạn chế và lỗi vi phạm chính sách nền tảng mạng xã hội",
      "tiêu chuẩn kiểm duyệt nội dung an toàn thương hiệu và pháp lý quảng cáo",
    ],
  },
  "data-analyst": {
    specialtyLabel: "Đo lường KPI Marketing, Phân tích phễu & Attribution",
    upgradeGoal:
      "Đọc đúng chỉ số hiệu quả theo từng kênh, phát hiện điểm nghẽn phễu và báo cáo chính xác.",
    topicTemplates: [
      "chỉ số KPI quan trọng đo lường hiệu quả phễu marketing đa kênh",
      "phương pháp phân tích dữ liệu chuyển đổi và hành trình khách hàng",
      "cách đánh giá hiệu quả nội dung theo doanh thu thực tế thay vì lượt thích",
    ],
  },
  "growth-optimizer": {
    specialtyLabel: "Thử nghiệm A/B Testing, CRO & Tăng trưởng lặp",
    upgradeGoal:
      "Đề xuất các thí nghiệm tăng trưởng có tác động cao để liên tục cải thiện tỷ lệ chuyển đổi.",
    topicTemplates: [
      "phương pháp A/B testing tối ưu tỷ lệ chuyển đổi CRO marketing",
      "chiến lược growth hacking bền vững cho doanh nghiệp {sector}",
      "cách tối ưu từng bước trong phễu bán hàng để tăng doanh thu",
    ],
  },
  "visual-designer": {
    specialtyLabel: "Thiết kế Banner, Carousel & Nhận diện Hình ảnh Thương hiệu",
    upgradeGoal:
      "Tối ưu bố cục ảnh bài đăng Facebook/Website, phối màu thương hiệu và tăng tỷ lệ dừng lướt trên di động.",
    topicTemplates: [
      "xu hướng thiết kế banner quảng cáo và carousel mạng xã hội thu hút",
      "nguyên tắc phối màu và typography thiết kế bài đăng mobile first",
      "cách thiết kế hình ảnh minh họa chuyên nghiệp cho {sector}",
    ],
  },
  "thumbnail-designer": {
    specialtyLabel: "Thiết kế Thumbnail Video TikTok/Reels/YouTube tối ưu CTR",
    upgradeGoal:
      "Tăng tỷ lệ nhấp xem video thông qua tiêu đề bìa 3-5 từ sắc bén, tương phản mạnh và đúng vùng an toàn 9:16.",
    topicTemplates: [
      "công thức thiết kế thumbnail YouTube TikTok tăng tỷ lệ click CTR",
      "cách viết chữ nổi ngắn gọn và chọn khung hình bìa video viral",
      "xu hướng thiết kế ảnh bìa video ngắn giữ chân người xem {sector}",
    ],
  },
  "xianxia-fairy": {
    specialtyLabel: "Kể chuyện Thương hiệu (Brand Storytelling) & Thẩm mỹ Đại sứ 3D",
    upgradeGoal:
      "Nâng tầm sức hút cảm xúc và bản sắc nghệ thuật cho các chiến dịch truyền thông thương hiệu.",
    topicTemplates: [
      "nghệ thuật kể chuyện thương hiệu brand storytelling chạm cảm xúc khách hàng",
      "xu hướng sử dụng nhân vật đại sứ ảo 3D virtual influencer trong marketing {sector}",
      "cách xây dựng thông điệp truyền cảm hứng tăng độ gắn kết cộng đồng",
    ],
  },
};

export interface AgentLearningPlan {
  specialtyLabel: string;
  upgradeGoal: string;
  recommendedQuery: string;
  suggestedTopics: string[];
}

function getDayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

function hashSlug(slug: string): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function sanitizeIndustryForSearch(raw?: string | null): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return DEFAULT_SECTOR;
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^www\./i.test(trimmed) ||
    /\.(com|vn|net|org|io|edu|co|ai|biz|info)(\.[a-z]{2,})?$/i.test(trimmed)
  ) {
    return DEFAULT_SECTOR;
  }
  return trimmed;
}

/**
 * Returns the specialized Internet learning curriculum and today's rotating query
 * dedicated to a specific AI Agent's profession and mission.
 */
export function buildAgentLearningPlan(params: {
  agentSlug: string;
  agentRole: string;
  industry?: string | null;
  now?: Date;
}): AgentLearningPlan {
  const sector = sanitizeIndustryForSearch(params.industry);
  const blueprint = AGENT_CURRICULUM_MAP[params.agentSlug];

  if (!blueprint) {
    const fallbackTopics = [
      `xu hướng chuyên môn ${params.agentRole} ${sector}`.slice(0, 120),
      `kỹ năng nâng cao cho ${params.agentRole} năm 2026`.slice(0, 120),
      `best practices ${params.agentRole} ${sector}`.slice(0, 120),
    ];
    return {
      specialtyLabel: params.agentRole,
      upgradeGoal: `Cập nhật kiến thức chuyên môn mới nhất để nâng cao chất lượng công việc của ${params.agentRole}.`,
      recommendedQuery: fallbackTopics[0]!,
      suggestedTopics: fallbackTopics,
    };
  }

  const resolvedTopics = blueprint.topicTemplates.map((tpl) =>
    tpl.replace(/\{sector\}/g, sector).slice(0, 130),
  );

  // Rotate daily so the agent learns a different angle of its specialty each day
  const now = params.now ?? new Date();
  const rotationIndex =
    (getDayOfYear(now) + hashSlug(params.agentSlug)) % resolvedTopics.length;

  return {
    specialtyLabel: blueprint.specialtyLabel,
    upgradeGoal: blueprint.upgradeGoal,
    recommendedQuery: resolvedTopics[rotationIndex]!,
    suggestedTopics: resolvedTopics,
  };
}
