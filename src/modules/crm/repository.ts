import "server-only";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/database";
import {
  campaigns,
  conversationMessages,
  conversations,
  leadActivities,
  leads,
  leadStatusHistory,
  workspaceMembers,
} from "@/database/schema";
import type { LeadStage, QualificationTier } from "./schemas";

export type LeadRow = typeof leads.$inferSelect;
export type LeadActivityRow = typeof leadActivities.$inferSelect;
export type LeadStatusHistoryRow = typeof leadStatusHistory.$inferSelect;
export type ConversationRow = typeof conversations.$inferSelect;
export type ConversationMessageRow = typeof conversationMessages.$inferSelect;

export interface LeadOverviewMetrics {
  totalLeads: number;
  hotLeads: number;
  wonLeads: number;
  pendingHandoffs: number;
  pipelineValueVnd: number;
  wonValueVnd: number;
  pendingDrafts: number;
}

export class CrmRepository {
  async listLeads(
    workspaceId: string,
    filters?: {
      stage?: LeadStage;
      tier?: QualificationTier;
      handoffOnly?: boolean;
      search?: string;
      limit?: number;
    },
  ): Promise<LeadRow[]> {
    const db = getDb();
    const conditions = [eq(leads.workspaceId, workspaceId)];

    if (filters?.stage) {
      conditions.push(eq(leads.stage, filters.stage));
    }
    if (filters?.tier) {
      conditions.push(eq(leads.qualificationTier, filters.tier));
    }
    if (filters?.handoffOnly) {
      conditions.push(eq(leads.requiresHumanHandoff, true));
    }
    if (filters?.search && filters.search.trim().length > 0) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(
        or(
          ilike(leads.fullName, pattern),
          ilike(leads.email, pattern),
          ilike(leads.phone, pattern),
          ilike(leads.company, pattern),
          ilike(leads.needSummary, pattern),
        )!,
      );
    }

    return db
      .select()
      .from(leads)
      .where(and(...conditions))
      .orderBy(
        desc(
          sql`greatest(coalesce((select max(${conversations.lastMessageAt}) from ${conversations} where ${conversations.leadId} = ${leads.id} and ${conversations.workspaceId} = ${leads.workspaceId}), ${leads.updatedAt}), ${leads.updatedAt})`,
        ),
      )
      .limit(filters?.limit ?? 200);
  }

  async campaignExistsInWorkspace(
    workspaceId: string,
    campaignId: string,
  ): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(
        and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, campaignId)),
      )
      .limit(1);
    return Boolean(row);
  }

  async isWorkspaceMember(
    workspaceId: string,
    userId: string,
  ): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.status, "active"),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async findLeadById(
    workspaceId: string,
    leadId: string,
  ): Promise<LeadRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, leadId)))
      .limit(1);
    return row ?? null;
  }

  async findDuplicateLead(
    workspaceId: string,
    emailNormalized: string | null,
    phoneNormalized: string | null,
  ): Promise<LeadRow | null> {
    if (!emailNormalized && !phoneNormalized) return null;
    const db = getDb();
    const matchers = [];
    if (emailNormalized) {
      matchers.push(eq(leads.emailNormalized, emailNormalized));
    }
    if (phoneNormalized) {
      matchers.push(eq(leads.phoneNormalized, phoneNormalized));
    }
    const [row] = await db
      .select()
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), or(...matchers)!))
      .limit(1);
    return row ?? null;
  }

  async createLeadWithInitialHistory(params: {
    lead: typeof leads.$inferInsert;
    history: typeof leadStatusHistory.$inferInsert;
    activity: typeof leadActivities.$inferInsert;
  }): Promise<LeadRow> {
    const db = getDb();
    return db.transaction(async (tx) => {
      const [inserted] = await tx.insert(leads).values(params.lead).returning();
      await tx.insert(leadStatusHistory).values(params.history);
      await tx.insert(leadActivities).values(params.activity);
      return inserted!;
    });
  }

  async updateLead(
    workspaceId: string,
    leadId: string,
    patch: Partial<typeof leads.$inferInsert>,
  ): Promise<LeadRow | null> {
    const db = getDb();
    const [updated] = await db
      .update(leads)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, leadId)))
      .returning();
    return updated ?? null;
  }

  async deleteLead(workspaceId: string, leadId: string): Promise<boolean> {
    const db = getDb();
    const deleted = await db
      .delete(leads)
      .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, leadId)))
      .returning({ id: leads.id });
    return deleted.length > 0;
  }

  async listActivities(
    workspaceId: string,
    leadId: string,
    limit = 60,
  ): Promise<LeadActivityRow[]> {
    const db = getDb();
    return db
      .select()
      .from(leadActivities)
      .where(
        and(
          eq(leadActivities.workspaceId, workspaceId),
          eq(leadActivities.leadId, leadId),
        ),
      )
      .orderBy(desc(leadActivities.createdAt))
      .limit(limit);
  }

  async insertActivity(
    values: typeof leadActivities.$inferInsert,
  ): Promise<LeadActivityRow> {
    const db = getDb();
    const [row] = await db.insert(leadActivities).values(values).returning();
    return row!;
  }

  async listStatusHistory(
    workspaceId: string,
    leadId: string,
  ): Promise<LeadStatusHistoryRow[]> {
    const db = getDb();
    return db
      .select()
      .from(leadStatusHistory)
      .where(
        and(
          eq(leadStatusHistory.workspaceId, workspaceId),
          eq(leadStatusHistory.leadId, leadId),
        ),
      )
      .orderBy(desc(leadStatusHistory.createdAt))
      .limit(50);
  }

  async insertStatusHistory(
    values: typeof leadStatusHistory.$inferInsert,
  ): Promise<LeadStatusHistoryRow> {
    const db = getDb();
    const [row] = await db.insert(leadStatusHistory).values(values).returning();
    return row!;
  }

  async listConversationsForLead(
    workspaceId: string,
    leadId: string,
  ): Promise<
    Array<ConversationRow & { messages: ConversationMessageRow[] }>
  > {
    const db = getDb();
    const convs = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          eq(conversations.leadId, leadId),
        ),
      )
      .orderBy(desc(conversations.lastMessageAt))
      .limit(20);

    if (convs.length === 0) return [];

    const results = await Promise.all(
      convs.map(async (conv) => {
        const msgs = await db
          .select()
          .from(conversationMessages)
          .where(
            and(
              eq(conversationMessages.workspaceId, workspaceId),
              eq(conversationMessages.conversationId, conv.id),
            ),
          )
          .orderBy(conversationMessages.createdAt)
          .limit(100);
        return { ...conv, messages: msgs };
      }),
    );

    return results;
  }

  async findConversationById(
    workspaceId: string,
    conversationId: string,
  ): Promise<ConversationRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          eq(conversations.id, conversationId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async createConversation(
    values: typeof conversations.$inferInsert,
  ): Promise<ConversationRow> {
    const db = getDb();
    const [row] = await db.insert(conversations).values(values).returning();
    return row!;
  }

  async updateConversation(
    workspaceId: string,
    conversationId: string,
    patch: Partial<typeof conversations.$inferInsert>,
  ): Promise<ConversationRow | null> {
    const db = getDb();
    const [updated] = await db
      .update(conversations)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          eq(conversations.id, conversationId),
        ),
      )
      .returning();
    return updated ?? null;
  }

  async listConversationMessages(
    workspaceId: string,
    conversationId: string,
  ): Promise<ConversationMessageRow[]> {
    const db = getDb();
    return db
      .select()
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.workspaceId, workspaceId),
          eq(conversationMessages.conversationId, conversationId),
        ),
      )
      .orderBy(conversationMessages.createdAt)
      .limit(100);
  }

  async findMessageById(
    workspaceId: string,
    conversationId: string,
    messageId: string,
  ): Promise<ConversationMessageRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.workspaceId, workspaceId),
          eq(conversationMessages.conversationId, conversationId),
          eq(conversationMessages.id, messageId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async insertMessage(
    values: typeof conversationMessages.$inferInsert,
  ): Promise<ConversationMessageRow> {
    const db = getDb();
    const [row] = await db
      .insert(conversationMessages)
      .values(values)
      .returning();
    return row!;
  }

  async updateMessage(
    workspaceId: string,
    conversationId: string,
    messageId: string,
    patch: Partial<typeof conversationMessages.$inferInsert>,
  ): Promise<ConversationMessageRow | null> {
    const db = getDb();
    const [updated] = await db
      .update(conversationMessages)
      .set(patch)
      .where(
        and(
          eq(conversationMessages.workspaceId, workspaceId),
          eq(conversationMessages.conversationId, conversationId),
          eq(conversationMessages.id, messageId),
        ),
      )
      .returning();
    return updated ?? null;
  }

  async getOverviewMetrics(workspaceId: string): Promise<LeadOverviewMetrics> {
    const db = getDb();
    const [leadAgg] = await db
      .select({
        totalLeads: sql<number>`count(*)::int`,
        hotLeads: sql<number>`count(*) filter (where ${leads.qualificationTier} = 'HOT')::int`,
        wonLeads: sql<number>`count(*) filter (where ${leads.stage} = 'won')::int`,
        pendingHandoffs: sql<number>`count(*) filter (where ${leads.requiresHumanHandoff} = true)::int`,
        pipelineValueVnd: sql<number>`coalesce(sum(${leads.estimatedValueVnd}) filter (where ${leads.stage} not in ('won', 'lost')), 0)::bigint`,
        wonValueVnd: sql<number>`coalesce(sum(${leads.estimatedValueVnd}) filter (where ${leads.stage} = 'won'), 0)::bigint`,
      })
      .from(leads)
      .where(eq(leads.workspaceId, workspaceId));

    const [draftAgg] = await db
      .select({
        pendingDrafts: sql<number>`count(*)::int`,
      })
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.workspaceId, workspaceId),
          eq(conversationMessages.approvalStatus, "pending_review"),
        ),
      );

    return {
      totalLeads: Number(leadAgg?.totalLeads ?? 0),
      hotLeads: Number(leadAgg?.hotLeads ?? 0),
      wonLeads: Number(leadAgg?.wonLeads ?? 0),
      pendingHandoffs: Number(leadAgg?.pendingHandoffs ?? 0),
      pipelineValueVnd: Number(leadAgg?.pipelineValueVnd ?? 0),
      wonValueVnd: Number(leadAgg?.wonValueVnd ?? 0),
      pendingDrafts: Number(draftAgg?.pendingDrafts ?? 0),
    };
  }
}
