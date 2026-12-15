import "server-only";
import crypto from "crypto";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { ConflictError } from "@/core/errors/app-error";
import { getDb, type Database } from "@/database";
import {
  approvalRequests,
  campaigns,
  contentCalendar,
  contentIdeas,
  contentItems,
  contentReviews,
  contentVersions,
  marketResearch,
  marketingTrends,
  seoContentBriefs,
  seoKeywords,
  type ContentSeoMeta,
  type QualityCriteriaScores,
  type ResearchInsightItem,
  type ResearchSourceItem,
  type ReviewIssueItem,
} from "@/database/schema";

export class MarketingRepository {
  constructor(private readonly db: Database = getDb()) {}

  // --- Market Research ---
  async listResearch(workspaceId: string) {
    return this.db
      .select()
      .from(marketResearch)
      .where(eq(marketResearch.workspaceId, workspaceId))
      .orderBy(desc(marketResearch.createdAt))
      .limit(40);
  }

  async createResearch(params: {
    workspaceId: string;
    title: string;
    topic: string;
    marketSegment: string;
    summary: string;
    insights: ResearchInsightItem[];
    unmetNeeds: string[];
    sources: ResearchSourceItem[];
    limitations: string[];
    executionId: string | null;
    createdByUserId: string | null;
  }) {
    const [created] = await this.db
      .insert(marketResearch)
      .values({ id: crypto.randomUUID(), ...params })
      .returning();
    return created!;
  }

  // --- Trends ---
  async listTrends(workspaceId: string) {
    return this.db
      .select()
      .from(marketingTrends)
      .where(eq(marketingTrends.workspaceId, workspaceId))
      .orderBy(desc(marketingTrends.brandRelevanceScore), desc(marketingTrends.createdAt))
      .limit(50);
  }

  async createTrend(params: {
    workspaceId: string;
    title: string;
    topic: string;
    sourceName: string;
    sourceUrl: string | null;
    brandRelevanceScore: number;
    summary: string;
    verified: boolean;
  }) {
    const [created] = await this.db
      .insert(marketingTrends)
      .values({ id: crypto.randomUUID(), ...params, status: "new" })
      .returning();
    return created!;
  }

  async updateTrendStatus(workspaceId: string, trendId: string, status: string) {
    const [updated] = await this.db
      .update(marketingTrends)
      .set({ status, updatedAt: new Date() })
      .where(
        and(
          eq(marketingTrends.workspaceId, workspaceId),
          eq(marketingTrends.id, trendId),
        ),
      )
      .returning();
    return updated ?? null;
  }

  // --- Campaigns ---
  async listCampaigns(workspaceId: string) {
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(campaigns)
        .where(eq(campaigns.workspaceId, workspaceId))
        .orderBy(desc(campaigns.createdAt)),
      this.db
        .select({
          campaignId: contentItems.campaignId,
          value: count(),
        })
        .from(contentItems)
        .where(eq(contentItems.workspaceId, workspaceId))
        .groupBy(contentItems.campaignId),
    ]);

    const countMap = new Map<string, number>();
    for (const c of countRows) {
      if (c.campaignId) {
        countMap.set(c.campaignId, Number(c.value ?? 0));
      }
    }

    return rows.map((r) => ({
      ...r,
      contentCount: countMap.get(r.id) ?? 0,
    }));
  }

  async findCampaignById(workspaceId: string, campaignId: string) {
    const [row] = await this.db
      .select()
      .from(campaigns)
      .where(
        and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, campaignId)),
      )
      .limit(1);
    return row ?? null;
  }

  async createCampaign(params: {
    workspaceId: string;
    name: string;
    slug: string;
    objective: string;
    targetAudience: string;
    channels: string[];
    status: string;
    startDate: Date | null;
    endDate: Date | null;
    createdByUserId: string | null;
  }) {
    const [created] = await this.db
      .insert(campaigns)
      .values({ id: crypto.randomUUID(), ...params })
      .returning();
    return created!;
  }

  // --- Ideas ---
  async listIdeas(workspaceId: string) {
    return this.db
      .select()
      .from(contentIdeas)
      .where(eq(contentIdeas.workspaceId, workspaceId))
      .orderBy(desc(contentIdeas.createdAt), desc(contentIdeas.score))
      .limit(80);
  }

  async findIdeaById(workspaceId: string, ideaId: string) {
    const [idea] = await this.db
      .select()
      .from(contentIdeas)
      .where(
        and(eq(contentIdeas.workspaceId, workspaceId), eq(contentIdeas.id, ideaId)),
      )
      .limit(1);
    return idea ?? null;
  }

  async findExistingNormalizedIdeaTitles(
    workspaceId: string,
    normalizedTitles: readonly string[],
  ): Promise<Set<string>> {
    if (normalizedTitles.length === 0) return new Set();
    const rows = await this.db
      .select({ normalizedTitle: contentIdeas.normalizedTitle })
      .from(contentIdeas)
      .where(
        and(
          eq(contentIdeas.workspaceId, workspaceId),
          inArray(contentIdeas.normalizedTitle, [...normalizedTitles]),
        ),
      );
    return new Set(rows.map((r) => r.normalizedTitle));
  }

  async createIdeasBatch(
    items: Array<{
      workspaceId: string;
      campaignId: string | null;
      title: string;
      normalizedTitle: string;
      channel: string;
      targetPersona: string;
      hook: string;
      cta: string;
      score: number;
      rationale: string;
      isDuplicate: boolean;
      status: string;
      executionId: string | null;
    }>,
  ) {
    if (items.length === 0) return [];
    return this.db
      .insert(contentIdeas)
      .values(items.map((item) => ({ id: crypto.randomUUID(), ...item })))
      .returning();
  }

  async updateIdeaStatus(workspaceId: string, ideaId: string, status: string) {
    const [updated] = await this.db
      .update(contentIdeas)
      .set({ status, updatedAt: new Date() })
      .where(
        and(eq(contentIdeas.workspaceId, workspaceId), eq(contentIdeas.id, ideaId)),
      )
      .returning();
    return updated ?? null;
  }

  async deleteIdea(workspaceId: string, ideaId: string) {
    const [deleted] = await this.db
      .delete(contentIdeas)
      .where(
        and(eq(contentIdeas.workspaceId, workspaceId), eq(contentIdeas.id, ideaId)),
      )
      .returning();
    return deleted ?? null;
  }

  async deleteContentItem(workspaceId: string, contentId: string) {
    const [deleted] = await this.db
      .delete(contentItems)
      .where(
        and(
          eq(contentItems.workspaceId, workspaceId),
          eq(contentItems.id, contentId),
        ),
      )
      .returning();
    return deleted ?? null;
  }

  // --- Content Studio, Versions, Reviews, Approvals ---
  async listContents(workspaceId: string) {
    return this.db
      .select()
      .from(contentItems)
      .where(eq(contentItems.workspaceId, workspaceId))
      .orderBy(desc(contentItems.updatedAt))
      .limit(60);
  }

  async getContentDetail(workspaceId: string, contentId: string) {
    const [item] = await this.db
      .select()
      .from(contentItems)
      .where(
        and(
          eq(contentItems.workspaceId, workspaceId),
          eq(contentItems.id, contentId),
        ),
      )
      .limit(1);
    if (!item) return null;

    const [versions, reviews, approvals] = await Promise.all([
      this.db
        .select()
        .from(contentVersions)
        .where(
          and(
            eq(contentVersions.workspaceId, workspaceId),
            eq(contentVersions.contentItemId, contentId),
          ),
        )
        .orderBy(desc(contentVersions.version)),
      this.db
        .select()
        .from(contentReviews)
        .where(
          and(
            eq(contentReviews.workspaceId, workspaceId),
            eq(contentReviews.contentItemId, contentId),
          ),
        )
        .orderBy(desc(contentReviews.createdAt)),
      this.db
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.workspaceId, workspaceId),
            eq(approvalRequests.resourceType, "content_item"),
            eq(approvalRequests.resourceId, contentId),
          ),
        )
        .orderBy(desc(approvalRequests.createdAt)),
    ]);

    return { item, versions, reviews, approvals };
  }

  async createContentWithInitialVersion(params: {
    workspaceId: string;
    campaignId: string | null;
    ideaId: string | null;
    title: string;
    channel: string;
    hook: string;
    body: string;
    cta: string;
    hashtags: string[];
    seoMeta: ContentSeoMeta;
    createdByType: "user" | "agent" | "service";
    createdById: string;
    createdByUserId: string | null;
    executionId: string | null;
  }) {
    const contentId = crypto.randomUUID();
    const now = new Date();

    return this.db.transaction(async (tx) => {
      const [item] = await tx
        .insert(contentItems)
        .values({
          id: contentId,
          workspaceId: params.workspaceId,
          campaignId: params.campaignId,
          ideaId: params.ideaId,
          title: params.title,
          channel: params.channel,
          status: "draft",
          currentVersion: 1,
          revisionCount: 0,
          maxRevisions: 5,
          createdByUserId: params.createdByUserId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [version] = await tx
        .insert(contentVersions)
        .values({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          contentItemId: contentId,
          version: 1,
          title: params.title,
          hook: params.hook,
          body: params.body,
          cta: params.cta,
          hashtags: params.hashtags,
          seoMeta: params.seoMeta,
          changeSummary: "Phiên bản khởi tạo v1",
          createdByType: params.createdByType,
          createdById: params.createdById,
          executionId: params.executionId,
          createdAt: now,
        })
        .returning();

      if (params.ideaId) {
        await tx
          .update(contentIdeas)
          .set({ status: "in_production", updatedAt: now })
          .where(
            and(
              eq(contentIdeas.workspaceId, params.workspaceId),
              eq(contentIdeas.id, params.ideaId),
            ),
          );
      }

      return { item: item!, version: version! };
    });
  }

  async appendContentVersion(params: {
    workspaceId: string;
    contentItemId: string;
    title: string;
    hook: string;
    body: string;
    cta: string;
    hashtags: string[];
    seoMeta: ContentSeoMeta;
    changeSummary: string;
    createdByType: "user" | "agent" | "service";
    createdById: string;
    executionId: string | null;
    incrementRevisionCount: boolean;
  }) {
    return this.db.transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        )
        .for("update")
        .limit(1);

      if (!item) return null;

      if (item.status === "published") {
        throw new ConflictError(
          "Không thể chỉnh sửa bài viết đã xuất bản (published).",
        );
      }

      if (params.incrementRevisionCount) {
        if (
          !["draft", "revise", "blocked", "rejected", "pending_approval"].includes(
            item.status,
          )
        ) {
          throw new ConflictError(
            `Không thể chạy AI chỉnh sửa cho bài viết ở trạng thái '${item.status}'.`,
          );
        }
        if (item.revisionCount >= item.maxRevisions) {
          throw new ConflictError(
            `Bài viết đã đạt giới hạn tối đa ${item.maxRevisions} vòng chỉnh sửa tự động.`,
          );
        }
      }

      const nextVersion = item.currentVersion + 1;
      const nextRevisionCount = params.incrementRevisionCount
        ? item.revisionCount + 1
        : item.revisionCount;
      const now = new Date();

      const [version] = await tx
        .insert(contentVersions)
        .values({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          contentItemId: item.id,
          version: nextVersion,
          title: params.title,
          hook: params.hook,
          body: params.body,
          cta: params.cta,
          hashtags: params.hashtags,
          seoMeta: params.seoMeta,
          changeSummary: params.changeSummary,
          createdByType: params.createdByType,
          createdById: params.createdById,
          executionId: params.executionId,
          createdAt: now,
        })
        .returning();

      // Cancel any active scheduled calendar entries since content changed and approval is invalidated
      await tx
        .update(contentCalendar)
        .set({ status: "cancelled", updatedAt: now })
        .where(
          and(
            eq(contentCalendar.workspaceId, params.workspaceId),
            eq(contentCalendar.contentItemId, item.id),
            eq(contentCalendar.status, "scheduled"),
          ),
        );

      const [updatedItem] = await tx
        .update(contentItems)
        .set({
          title: params.title,
          currentVersion: nextVersion,
          revisionCount: nextRevisionCount,
          // Editing invalidates previous approval until re-reviewed/re-approved
          status: "draft",
          approvedVersion: null,
          scheduledAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, item.id),
          ),
        )
        .returning();

      return { item: updatedItem!, version: version! };
    });
  }

  async recordReviewAndUpdateStatus(params: {
    workspaceId: string;
    contentItemId: string;
    contentVersion: number;
    reviewerType: string;
    reviewerId: string;
    totalScore: number;
    criteriaScores: QualityCriteriaScores;
    strengths: string[];
    issues: ReviewIssueItem[];
    hasCriticalViolation: boolean;
    finalDecision: "PASS" | "REVISE" | "BLOCKED";
    nextStatus: string;
    executionId: string | null;
    createPendingApproval: boolean;
    requestedByType: string;
    requestedById: string;
  }) {
    return this.db.transaction(async (tx) => {
      const [lockedItem] = await tx
        .select()
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        )
        .for("update")
        .limit(1);

      if (!lockedItem) {
        throw new ConflictError("Không tìm thấy bài viết để lưu kết quả kiểm định.");
      }
      if (["approved", "scheduled", "published"].includes(lockedItem.status)) {
        throw new ConflictError(
          `Không thể ghi đè kiểm định trên bài viết ở trạng thái '${lockedItem.status}'.`,
        );
      }
      if (lockedItem.currentVersion !== params.contentVersion) {
        throw new ConflictError(
          `Phiên bản bài viết đã thay đổi (v${params.contentVersion} -> v${lockedItem.currentVersion}) trong lúc đang kiểm định. Vui lòng chạy lại Quality Gate trên phiên bản mới nhất.`,
        );
      }

      const [roundRow] = await tx
        .select({
          maxRound: sql<number>`coalesce(max(${contentReviews.reviewRound}), 0)`,
        })
        .from(contentReviews)
        .where(
          and(
            eq(contentReviews.workspaceId, params.workspaceId),
            eq(contentReviews.contentItemId, params.contentItemId),
          ),
        );
      const reviewRound = Number(roundRow?.maxRound ?? 0) + 1;

      const now = new Date();
      const [review] = await tx
        .insert(contentReviews)
        .values({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          contentItemId: params.contentItemId,
          contentVersion: params.contentVersion,
          reviewRound,
          reviewerType: params.reviewerType,
          reviewerId: params.reviewerId,
          totalScore: params.totalScore,
          criteriaScores: params.criteriaScores,
          strengths: params.strengths,
          issues: params.issues,
          hasCriticalViolation: params.hasCriticalViolation,
          finalDecision: params.finalDecision,
          executionId: params.executionId,
          createdAt: now,
        })
        .returning();

      const [updatedItem] = await tx
        .update(contentItems)
        .set({
          status: params.nextStatus,
          latestScore: params.totalScore,
          latestVerdict: params.finalDecision,
          updatedAt: now,
        })
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        )
        .returning();

      let approval = null;
      if (params.createPendingApproval) {
        const [existingPending] = await tx
          .select()
          .from(approvalRequests)
          .where(
            and(
              eq(approvalRequests.workspaceId, params.workspaceId),
              eq(approvalRequests.resourceType, "content_item"),
              eq(approvalRequests.resourceId, params.contentItemId),
              eq(approvalRequests.contentVersion, params.contentVersion),
              eq(approvalRequests.status, "pending"),
            ),
          )
          .limit(1);

        if (existingPending) {
          approval = existingPending;
        } else {
          const [createdApproval] = await tx
            .insert(approvalRequests)
            .values({
              id: crypto.randomUUID(),
              workspaceId: params.workspaceId,
              resourceType: "content_item",
              resourceId: params.contentItemId,
              contentVersion: params.contentVersion,
              status: "pending",
              requestedByType: params.requestedByType,
              requestedById: params.requestedById,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          approval = createdApproval!;
        }
      }

      return { review: review!, item: updatedItem!, approval };
    });
  }

  async markNeedsManualReview(workspaceId: string, contentItemId: string) {
    const [updated] = await this.db
      .update(contentItems)
      .set({ status: "needs_manual_review", updatedAt: new Date() })
      .where(
        and(
          eq(contentItems.workspaceId, workspaceId),
          eq(contentItems.id, contentItemId),
          eq(contentItems.status, "revise"),
        ),
      )
      .returning();
    return updated ?? null;
  }

  async decideContentApproval(params: {
    workspaceId: string;
    contentItemId: string;
    contentVersion: number;
    decision: "approve" | "reject";
    decidedByUserId: string;
    note: string;
  }) {
    return this.db.transaction(async (tx) => {
      const [lockedItem] = await tx
        .select()
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        )
        .for("update")
        .limit(1);

      if (!lockedItem) {
        throw new ConflictError("Không tìm thấy bài viết cần phê duyệt.");
      }

      if (lockedItem.status === "published") {
        throw new ConflictError(
          "Không thể thay đổi quyết định phê duyệt trên bài viết đã xuất bản.",
        );
      }

      if (lockedItem.currentVersion !== params.contentVersion) {
        throw new ConflictError(
          `Bài viết đã có phiên bản mới (v${lockedItem.currentVersion}) trong lúc xử lý phê duyệt. Vui lòng kiểm tra và duyệt lại.`,
        );
      }

      if (params.decision === "approve") {
        if (lockedItem.status === "blocked") {
          throw new ConflictError(
            "Không thể phê duyệt bài viết đang bị chặn (BLOCKED) do vi phạm nghiêm trọng. Hãy chỉnh sửa và kiểm định lại.",
          );
        }
        if (lockedItem.status !== "pending_approval") {
          throw new ConflictError(
            `Bài viết ở trạng thái '${lockedItem.status}' chưa đạt Quality Gate (PASS). Hãy chỉnh sửa và chạy Kiểm định đạt >= 85 điểm trước khi phê duyệt.`,
          );
        }

        const [latestVersionReview] = await tx
          .select()
          .from(contentReviews)
          .where(
            and(
              eq(contentReviews.workspaceId, params.workspaceId),
              eq(contentReviews.contentItemId, params.contentItemId),
              eq(contentReviews.contentVersion, lockedItem.currentVersion),
            ),
          )
          .orderBy(desc(contentReviews.createdAt))
          .limit(1);

        if (
          !latestVersionReview ||
          latestVersionReview.finalDecision !== "PASS" ||
          latestVersionReview.hasCriticalViolation
        ) {
          throw new ConflictError(
            `Phiên bản v${lockedItem.currentVersion} chưa có kết quả kiểm định Quality Gate PASS hợp lệ.`,
          );
        }
      }

      const now = new Date();
      const status = params.decision === "approve" ? "approved" : "rejected";

      if (params.decision === "reject") {
        await tx
          .update(contentCalendar)
          .set({ status: "cancelled", updatedAt: now })
          .where(
            and(
              eq(contentCalendar.workspaceId, params.workspaceId),
              eq(contentCalendar.contentItemId, params.contentItemId),
              eq(contentCalendar.status, "scheduled"),
            ),
          );
      }

      const [updatedItem] = await tx
        .update(contentItems)
        .set({
          status,
          ...(params.decision === "approve"
            ? { approvedVersion: lockedItem.currentVersion }
            : { approvedVersion: null, scheduledAt: null }),
          updatedAt: now,
        })
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        )
        .returning();

      // Resolve any pending approval requests or insert an explicit decision log
      const updatedPending = await tx
        .update(approvalRequests)
        .set({
          status,
          decidedByUserId: params.decidedByUserId,
          decisionNote: params.note,
          decidedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(approvalRequests.workspaceId, params.workspaceId),
            eq(approvalRequests.resourceType, "content_item"),
            eq(approvalRequests.resourceId, params.contentItemId),
            eq(approvalRequests.status, "pending"),
          ),
        )
        .returning();

      let approval = updatedPending[0] ?? null;
      if (!approval) {
        const [inserted] = await tx
          .insert(approvalRequests)
          .values({
            id: crypto.randomUUID(),
            workspaceId: params.workspaceId,
            resourceType: "content_item",
            resourceId: params.contentItemId,
            contentVersion: lockedItem.currentVersion,
            status,
            requestedByType: "user",
            requestedById: params.decidedByUserId,
            decidedByUserId: params.decidedByUserId,
            decisionNote: params.note,
            decidedAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        approval = inserted!;
      }

      return { item: updatedItem!, approval };
    });
  }

  // --- Content Calendar ---
  async listCalendar(workspaceId: string) {
    return this.db
      .select({
        id: contentCalendar.id,
        contentItemId: contentCalendar.contentItemId,
        contentTitle: contentItems.title,
        approvedVersion: contentCalendar.approvedVersion,
        channel: contentCalendar.channel,
        scheduledFor: contentCalendar.scheduledFor,
        timezone: contentCalendar.timezone,
        status: contentCalendar.status,
        notes: contentCalendar.notes,
        createdAt: contentCalendar.createdAt,
      })
      .from(contentCalendar)
      .innerJoin(
        contentItems,
        and(
          eq(contentCalendar.contentItemId, contentItems.id),
          eq(contentItems.workspaceId, workspaceId),
        ),
      )
      .where(eq(contentCalendar.workspaceId, workspaceId))
      .orderBy(desc(contentCalendar.scheduledFor))
      .limit(80);
  }

  async scheduleContent(params: {
    workspaceId: string;
    contentItemId: string;
    approvedVersion: number;
    channel: string;
    scheduledFor: Date;
    timezone: string;
    notes: string;
    createdByUserId: string | null;
  }) {
    return this.db.transaction(async (tx) => {
      const [lockedItem] = await tx
        .select()
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        )
        .for("update")
        .limit(1);

      if (
        !lockedItem ||
        (lockedItem.status !== "approved" && lockedItem.status !== "scheduled") ||
        lockedItem.approvedVersion === null ||
        lockedItem.approvedVersion !== params.approvedVersion ||
        lockedItem.approvedVersion !== lockedItem.currentVersion
      ) {
        throw new ConflictError(
          "Chỉ được phép lên lịch cho phiên bản nội dung mới nhất đã được phê duyệt (APPROVED).",
        );
      }

      const now = new Date();
      const [entry] = await tx
        .insert(contentCalendar)
        .values({
          id: crypto.randomUUID(),
          ...params,
          status: "scheduled",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx
        .update(contentItems)
        .set({
          status: "scheduled",
          scheduledAt: params.scheduledFor,
          updatedAt: now,
        })
        .where(
          and(
            eq(contentItems.workspaceId, params.workspaceId),
            eq(contentItems.id, params.contentItemId),
          ),
        );

      return entry!;
    });
  }

  async cancelCalendarEntry(workspaceId: string, entryId: string) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [updated] = await tx
        .update(contentCalendar)
        .set({ status: "cancelled", updatedAt: now })
        .where(
          and(
            eq(contentCalendar.workspaceId, workspaceId),
            eq(contentCalendar.id, entryId),
            eq(contentCalendar.status, "scheduled"),
          ),
        )
        .returning();
      if (!updated) return null;

      const [remaining] = await tx
        .select({ value: count() })
        .from(contentCalendar)
        .where(
          and(
            eq(contentCalendar.workspaceId, workspaceId),
            eq(contentCalendar.contentItemId, updated.contentItemId),
            eq(contentCalendar.status, "scheduled"),
          ),
        );

      if (Number(remaining?.value ?? 0) === 0) {
        await tx
          .update(contentItems)
          .set({ status: "approved", scheduledAt: null, updatedAt: now })
          .where(
            and(
              eq(contentItems.workspaceId, workspaceId),
              eq(contentItems.id, updated.contentItemId),
              eq(contentItems.status, "scheduled"),
            ),
          );
      }

      return updated;
    });
  }

  // --- SEO Keywords & Briefs ---
  async listSeoKeywords(workspaceId: string) {
    return this.db
      .select()
      .from(seoKeywords)
      .where(eq(seoKeywords.workspaceId, workspaceId))
      .orderBy(desc(seoKeywords.createdAt))
      .limit(100);
  }

  async findSeoKeywordById(workspaceId: string, keywordId: string) {
    const [row] = await this.db
      .select()
      .from(seoKeywords)
      .where(
        and(
          eq(seoKeywords.workspaceId, workspaceId),
          eq(seoKeywords.id, keywordId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async createSeoKeyword(params: {
    workspaceId: string;
    keyword: string;
    searchIntent: string;
    topicCluster: string;
    priority: string;
    targetUrl: string | null;
    notes: string;
  }) {
    const [created] = await this.db
      .insert(seoKeywords)
      .values({ id: crypto.randomUUID(), ...params, status: "research" })
      .returning();
    return created!;
  }

  async deleteSeoKeyword(workspaceId: string, keywordId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(seoKeywords)
      .where(
        and(
          eq(seoKeywords.workspaceId, workspaceId),
          eq(seoKeywords.id, keywordId),
        ),
      )
      .returning({ id: seoKeywords.id });
    return deleted.length > 0;
  }

  async listSeoBriefs(workspaceId: string) {
    return this.db
      .select()
      .from(seoContentBriefs)
      .where(eq(seoContentBriefs.workspaceId, workspaceId))
      .orderBy(desc(seoContentBriefs.createdAt))
      .limit(50);
  }

  async createSeoBrief(params: {
    workspaceId: string;
    keywordId: string | null;
    primaryKeyword: string;
    searchIntent: string;
    secondaryKeywords: string[];
    topicCluster: string;
    metaTitle: string;
    metaDescription: string;
    slug: string;
    headingStructure: string[];
    internalLinkSuggestions: string[];
    technicalRecommendations: string[];
    executionId: string | null;
    createdByUserId: string | null;
  }) {
    const [created] = await this.db
      .insert(seoContentBriefs)
      .values({ id: crypto.randomUUID(), ...params })
      .returning();
    return created!;
  }

  async getMarketingOverviewMetrics(workspaceId: string) {
    const [[ideasRow], [pendingApprovalRow], [scheduledRow]] = await Promise.all([
      this.db
        .select({ value: count() })
        .from(contentIdeas)
        .where(eq(contentIdeas.workspaceId, workspaceId)),
      this.db
        .select({ value: count() })
        .from(contentItems)
        .where(
          and(
            eq(contentItems.workspaceId, workspaceId),
            eq(contentItems.status, "pending_approval"),
          ),
        ),
      this.db
        .select({ value: count() })
        .from(contentCalendar)
        .where(
          and(
            eq(contentCalendar.workspaceId, workspaceId),
            eq(contentCalendar.status, "scheduled"),
          ),
        ),
    ]);

    return {
      totalIdeas: Number(ideasRow?.value ?? 0),
      pendingApprovals: Number(pendingApprovalRow?.value ?? 0),
      scheduledPosts: Number(scheduledRow?.value ?? 0),
    };
  }
}
