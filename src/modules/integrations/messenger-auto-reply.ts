import "server-only";
import crypto from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { recordAuditLog } from "@/core/security/audit";
import { getDb } from "@/database";
import {
  conversationMessages,
  conversations,
  leads,
  platformIntegrations,
} from "@/database/schema";
import { CrmService } from "@/modules/crm/service";
import { computeDeterministicLeadScore } from "@/modules/crm/scoring";
import {
  sendApprovedFacebookMessengerReply,
  syncFacebookPageAndInbox,
  type FacebookSyncSummary,
} from "@/modules/integrations/facebook-sync";
import { sanitizeUntrustedWebText } from "@/modules/knowledge/web-learning";
import type { RequestActor } from "@/types/auth";

export interface FacebookAutoReplyConfig {
  integrationId: string;
  workspaceId: string;
  pageId: string;
  displayName: string;
  autoReplyEnabled: boolean;
  autoReplyAgentSlug: "sales-assistant" | "customer-care";
  webhookVerifyToken: string | null;
}

export interface AutoReplySweepResult {
  summary: FacebookSyncSummary;
  autoReplyEnabled: boolean;
  autoRepliedCount: number;
  draftedOnlyCount: number;
  skippedHandoffCount: number;
}

const activeAutoReplySweeps = new Set<string>();

function parseAutoReplyMeta(metadata: Record<string, unknown> | null | undefined) {
  const meta = metadata ?? {};
  const autoReplyEnabled = meta.autoReplyEnabled === true;
  const rawSlug = meta.autoReplyAgentSlug;
  const autoReplyAgentSlug: "sales-assistant" | "customer-care" =
    rawSlug === "customer-care" ? "customer-care" : "sales-assistant";
  const webhookVerifyToken =
    typeof meta.webhookVerifyToken === "string" && meta.webhookVerifyToken.trim()
      ? meta.webhookVerifyToken.trim()
      : null;
  return { autoReplyEnabled, autoReplyAgentSlug, webhookVerifyToken };
}

export async function getFacebookAutoReplyConfig(
  workspaceId: string,
): Promise<FacebookAutoReplyConfig | null> {
  const db = getDb();
  const [integration] = await db
    .select()
    .from(platformIntegrations)
    .where(
      and(
        eq(platformIntegrations.workspaceId, workspaceId),
        eq(platformIntegrations.platform, "facebook"),
        eq(platformIntegrations.mode, "live"),
        eq(platformIntegrations.status, "active"),
      ),
    )
    .orderBy(desc(platformIntegrations.updatedAt))
    .limit(1);

  if (!integration) return null;
  const parsed = parseAutoReplyMeta(integration.metadata);
  return {
    integrationId: integration.id,
    workspaceId: integration.workspaceId,
    pageId: integration.accountIdentifier,
    displayName: integration.displayName,
    ...parsed,
  };
}

export async function findFacebookIntegrationByPageId(
  pageId: string,
): Promise<FacebookAutoReplyConfig | null> {
  const db = getDb();
  const [integration] = await db
    .select()
    .from(platformIntegrations)
    .where(
      and(
        eq(platformIntegrations.platform, "facebook"),
        eq(platformIntegrations.accountIdentifier, pageId),
        eq(platformIntegrations.mode, "live"),
        eq(platformIntegrations.status, "active"),
      ),
    )
    .orderBy(desc(platformIntegrations.updatedAt))
    .limit(1);

  if (!integration) return null;
  const parsed = parseAutoReplyMeta(integration.metadata);
  return {
    integrationId: integration.id,
    workspaceId: integration.workspaceId,
    pageId: integration.accountIdentifier,
    displayName: integration.displayName,
    ...parsed,
  };
}

export async function verifyFacebookWebhookToken(
  verifyToken: string,
): Promise<boolean> {
  const envToken = process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN?.trim();
  if (envToken && verifyToken === envToken) {
    return true;
  }
  try {
    const db = getDb();
    const rows = await db
      .select({ metadata: platformIntegrations.metadata })
      .from(platformIntegrations)
      .where(
        and(
          eq(platformIntegrations.platform, "facebook"),
          eq(platformIntegrations.status, "active"),
        ),
      );
    return rows.some((r) => {
      const token = (r.metadata as Record<string, unknown> | null)
        ?.webhookVerifyToken;
      return typeof token === "string" && token.trim() === verifyToken;
    });
  } catch {
    return false;
  }
}

async function replyAndOptionallySend(params: {
  workspaceId: string;
  leadId: string;
  conversationId: string;
  customerMessage: string;
  agentSlug: "sales-assistant" | "customer-care";
  autoSend: boolean;
  actor: RequestActor;
  actorPermissions: readonly string[];
  correlationId: string;
}): Promise<"sent" | "drafted" | "handoff"> {
  const crmService = new CrmService();
  const draftRes = await crmService.suggestConversationReply({
    actor: params.actor,
    actorPermissions: params.actorPermissions,
    workspaceId: params.workspaceId,
    conversationId: params.conversationId,
    input: {
      assistantSlug: params.agentSlug,
      extraInstruction:
        "Khách hàng vừa nhắn tin trực tiếp qua Facebook Page Messenger. Trả lời ngắn gọn (2-4 câu), tự nhiên, thân thiện như nhân viên tư vấn thật và dẫn dắt lịch sự. Chỉ đặt requiresHumanHandoff=true khi khách khiếu nại gay gắt, đòi hoàn tiền/bồi thường, hoặc hỏi vấn đề pháp lý/khiếu kiện; với các câu hỏi tư vấn, chào hỏi, hỏi giá hoặc tin nhắn ngắn thông thường, hãy đặt requiresHumanHandoff=false để AI tự gửi trực tiếp.",
    },
    correlationId: params.correlationId,
  });

  if (draftRes.requiresHumanHandoff) {
    return "handoff";
  }

  if (!params.autoSend) {
    return "drafted";
  }

  await sendApprovedFacebookMessengerReply({
    workspaceId: params.workspaceId,
    leadId: params.leadId,
    conversationId: params.conversationId,
    messageText: draftRes.draftMessage.body,
    draftMessageId: draftRes.draftMessage.id,
    actor: params.actor,
    correlationId: params.correlationId,
  });

  await recordAuditLog({
    workspaceId: params.workspaceId,
    actorType: params.actor.type === "user" ? "user" : "service",
    actorId:
      params.actor.type === "user"
        ? params.actor.userId
        : params.actor.serviceAccountId,
    action: "crm.messenger_auto_replied",
    resourceType: "conversation",
    resourceId: params.conversationId,
    correlationId: params.correlationId,
    ipAddress: params.actor.ipAddress,
    metadata: {
      leadId: params.leadId,
      agentSlug: params.agentSlug,
      draftMessageId: draftRes.draftMessage.id,
    },
  });

  return "sent";
}

/**
 * Handles a real-time incoming message from Meta Messenger Webhook:
 * deduplicates, stores the customer message safely, generates AI Sales/CSKH reply,
 * and auto-sends via Meta Send API if `autoReplyEnabled` is turned ON for this Page.
 */
export async function processIncomingFacebookMessageAndReply(params: {
  workspaceId: string;
  psid: string;
  senderName?: string;
  messageText: string;
  fbMessageId?: string;
  actor: RequestActor;
  correlationId: string;
}): Promise<{ status: "duplicate" | "sent" | "drafted" | "handoff" }> {
  const cleanText = sanitizeUntrustedWebText(params.messageText).slice(0, 1800);
  if (!cleanText) {
    return { status: "duplicate" };
  }

  const db = getDb();

  if (params.fbMessageId) {
    const [existingMsg] = await db
      .select({ id: conversationMessages.id })
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.workspaceId, params.workspaceId),
          sql`${conversationMessages.metadata}->>'fbMessageId' = ${params.fbMessageId}`,
        ),
      )
      .limit(1);
    if (existingMsg) {
      return { status: "duplicate" };
    }
  }

  const psidTag = `fb_psid:${params.psid}`;
  const existingLeads = await db
    .select()
    .from(leads)
    .where(eq(leads.workspaceId, params.workspaceId));

  let lead = existingLeads.find((l) => (l.tags ?? []).includes(psidTag)) ?? null;
  const now = new Date();

  if (!lead) {
    const scoring = computeDeterministicLeadScore({
      needSummary: cleanText,
    });
    const [createdLead] = await db
      .insert(leads)
      .values({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        fullName: params.senderName?.trim() || `Khách Facebook ${params.psid.slice(-4)}`,
        source: "facebook",
        stage: "new",
        score: scoring.score,
        qualificationTier: scoring.qualificationTier,
        needSummary: cleanText.slice(0, 300),
        tags: [psidTag, "messenger_webhook"],
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    lead = createdLead!;
  }

  let [conv] = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.workspaceId, params.workspaceId),
        eq(conversations.leadId, lead.id),
        eq(conversations.channel, "facebook_messenger"),
      ),
    )
    .orderBy(desc(conversations.updatedAt))
    .limit(1);

  if (!conv) {
    const [createdConv] = await db
      .insert(conversations)
      .values({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        leadId: lead.id,
        channel: "facebook_messenger",
        subject: `Facebook Messenger — ${lead.fullName}`,
        status: "open",
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    conv = createdConv!;
  }

  await db.insert(conversationMessages).values({
    id: crypto.randomUUID(),
    workspaceId: params.workspaceId,
    conversationId: conv.id,
    senderType: "customer",
    senderId: lead.id,
    body: cleanText,
    approvalStatus: "not_required",
    metadata: {
      fbMessageId: params.fbMessageId ?? null,
      fbPsid: params.psid,
      viaWebhook: true,
    },
    createdAt: now,
  });

  await db
    .update(conversations)
    .set({ lastMessageAt: now, updatedAt: now })
    .where(eq(conversations.id, conv.id));

  if (conv.requiresHumanHandoff) {
    return { status: "handoff" };
  }

  const config = await getFacebookAutoReplyConfig(params.workspaceId);
  if (!config) {
    return { status: "drafted" };
  }

  const outcome = await replyAndOptionallySend({
    workspaceId: params.workspaceId,
    leadId: lead.id,
    conversationId: conv.id,
    customerMessage: cleanText,
    agentSlug: config.autoReplyAgentSlug,
    autoSend: config.autoReplyEnabled,
    actor: params.actor,
    actorPermissions: ["agents:execute", "leads:read", "leads:manage"],
    correlationId: params.correlationId,
  });

  return { status: outcome };
}

/**
 * Pulls latest Facebook Page messages and automatically replies to any unanswered
 * customer Messenger conversations when `autoReplyEnabled` is ON for this Business.
 */
export async function syncAndAutoReplyFacebookInbox(params: {
  workspaceId: string;
  actor: RequestActor;
  correlationId: string;
  autoReplyOverride?: boolean;
}): Promise<AutoReplySweepResult> {
  const summary = await syncFacebookPageAndInbox({
    workspaceId: params.workspaceId,
    actor: params.actor,
    correlationId: params.correlationId,
  });

  const config = await getFacebookAutoReplyConfig(params.workspaceId);
  const autoReplyEnabled =
    params.autoReplyOverride ?? config?.autoReplyEnabled ?? false;

  if (!config || !autoReplyEnabled) {
    return {
      summary,
      autoReplyEnabled,
      autoRepliedCount: 0,
      draftedOnlyCount: 0,
      skippedHandoffCount: 0,
    };
  }

  if (activeAutoReplySweeps.has(params.workspaceId)) {
    return {
      summary,
      autoReplyEnabled: true,
      autoRepliedCount: 0,
      draftedOnlyCount: 0,
      skippedHandoffCount: 0,
    };
  }

  activeAutoReplySweeps.add(params.workspaceId);
  let autoRepliedCount = 0;
  let draftedOnlyCount = 0;
  let skippedHandoffCount = 0;

  try {
    const db = getDb();
    const recentConvs = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, params.workspaceId),
          eq(conversations.channel, "facebook_messenger"),
          eq(conversations.requiresHumanHandoff, false),
        ),
      )
      .orderBy(desc(conversations.lastMessageAt))
      .limit(15);

    const recentWindowCutoff = Date.now() - 24 * 60 * 60 * 1000;

    for (const conv of recentConvs) {
      if (autoRepliedCount >= 5) break;

      const msgs = await db
        .select()
        .from(conversationMessages)
        .where(
          and(
            eq(conversationMessages.workspaceId, params.workspaceId),
            eq(conversationMessages.conversationId, conv.id),
          ),
        )
        .orderBy(desc(conversationMessages.createdAt))
        .limit(4);

      const latest = msgs[0];
      if (!latest || latest.senderType !== "customer") continue;
      if (latest.createdAt.getTime() < recentWindowCutoff) continue;

      const [lead] = await db
        .select()
        .from(leads)
        .where(
          and(
            eq(leads.workspaceId, params.workspaceId),
            eq(leads.id, conv.leadId),
          ),
        )
        .limit(1);
      if (!lead || !(lead.tags ?? []).some((t) => t.startsWith("fb_psid:"))) {
        continue;
      }

      try {
        const outcome = await replyAndOptionallySend({
          workspaceId: params.workspaceId,
          leadId: lead.id,
          conversationId: conv.id,
          customerMessage: latest.body,
          agentSlug: config.autoReplyAgentSlug,
          autoSend: true,
          actor: params.actor,
          actorPermissions: ["agents:execute", "leads:read", "leads:manage"],
          correlationId: params.correlationId,
        });
        if (outcome === "sent") autoRepliedCount++;
        else if (outcome === "handoff") skippedHandoffCount++;
        else draftedOnlyCount++;
      } catch {
        // Non-fatal: continue with next conversation
      }
    }
  } finally {
    activeAutoReplySweeps.delete(params.workspaceId);
  }

  return {
    summary,
    autoReplyEnabled: true,
    autoRepliedCount,
    draftedOnlyCount,
    skippedHandoffCount,
  };
}
