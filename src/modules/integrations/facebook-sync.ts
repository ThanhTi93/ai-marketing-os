import "server-only";
import crypto from "crypto";
import { and, desc, eq } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { decryptSecret } from "@/core/security/encryption";
import { getDb } from "@/database";
import {
  brands,
  conversationMessages,
  conversations,
  leads,
  platformIntegrations,
} from "@/database/schema";
import { getEnv } from "@/lib/env";
import { computeDeterministicLeadScore } from "@/modules/crm/scoring";
import { KnowledgeService } from "@/modules/knowledge/service";
import type { RequestActor } from "@/types/auth";

export interface FacebookSyncSummary {
  pageId: string;
  pageName: string;
  pageInfoSynced: boolean;
  contactInfoFound: {
    phone: string | null;
    email: string | null;
    address: string | null;
    website: string | null;
  };
  postsImported: number;
  leadsCreated: number;
  leadsUpdated: number;
  messagesImported: number;
  inboxWarning: string | null;
}

interface ActiveFacebookPageCreds {
  integrationId: string;
  pageId: string;
  displayName: string;
  accessToken: string;
}

async function getActiveFacebookLivePage(
  workspaceId: string,
): Promise<ActiveFacebookPageCreds> {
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

  if (!integration || !integration.encryptedCredentials) {
    throw new ValidationError(
      "Chưa có kết nối Facebook Page chế độ LIVE đang hoạt động. Hãy kết nối Page ID + Page Access Token trong mục Kênh Kết nối trước.",
    );
  }

  const env = getEnv();
  const decrypted = decryptSecret(
    integration.encryptedCredentials,
    env.ENCRYPTION_MASTER_KEY,
  );
  const creds = JSON.parse(decrypted) as {
    accessToken?: string;
    pageAccessToken?: string;
  };
  const accessToken = creds.pageAccessToken || creds.accessToken;
  if (!accessToken) {
    throw new ValidationError(
      "Kết nối Facebook Page thiếu Page Access Token hợp lệ.",
    );
  }

  let resolvedPageId = integration.accountIdentifier;
  let resolvedPageName = integration.displayName;
  let resolvedPageToken = accessToken;

  // Smart Auto-Resolution: if the user stored a User Access Token (or App ID instead of Graph Page ID),
  // automatically query /me/accounts to obtain the exact Graph Page ID + Page Access Token!
  try {
    const accRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token&limit=25&access_token=${encodeURIComponent(accessToken)}`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (accRes.ok) {
      const accJson = (await accRes.json()) as {
        data?: Array<{ id: string; name?: string; access_token?: string }>;
      };
      const pages = accJson.data ?? [];
      if (pages.length > 0) {
        const needle = integration.displayName.trim().toLowerCase();
        const matched =
          pages.find((p) => p.id === integration.accountIdentifier) ??
          pages.find(
            (p) =>
              needle.length >= 2 &&
              (p.name ?? "").toLowerCase().includes(needle),
          ) ??
          pages[0];
        if (matched?.id && matched.access_token) {
          resolvedPageId = matched.id;
          resolvedPageName = matched.name?.trim() || resolvedPageName;
          resolvedPageToken = matched.access_token;

          // Persist corrected Graph Page ID if it was previously an App/Profile ID
          if (matched.id !== integration.accountIdentifier) {
            await db
              .update(platformIntegrations)
              .set({
                accountIdentifier: matched.id,
                updatedAt: new Date(),
              })
              .where(eq(platformIntegrations.id, integration.id));
          }
        }
      }
    }
  } catch {
    // Already a Page Access Token (/me/accounts returns 400 on Page tokens) -> use as-is
  }

  return {
    integrationId: integration.id,
    pageId: resolvedPageId,
    displayName: resolvedPageName,
    accessToken: resolvedPageToken,
  };
}

/**
 * Syncs authentic Facebook Page metadata (phone, email, address, website, about),
 * recent Page posts (for Brand Voice & contact footer grounding), and Messenger Inbox
 * conversations into Workspace Knowledge Base + CRM Leads & Conversations.
 */
export async function syncFacebookPageAndInbox(params: {
  workspaceId: string;
  actor: RequestActor;
  correlationId: string;
}): Promise<FacebookSyncSummary> {
  const { workspaceId, actor, correlationId } = params;
  const fb = await getActiveFacebookLivePage(workspaceId);
  const db = getDb();
  const kbService = new KnowledgeService();

  let pageName = fb.displayName;
  let phone: string | null = null;
  let email: string | null = null;
  let address: string | null = null;
  let website: string | null = null;
  let aboutText = "";
  let pageInfoSynced = false;
  let postsImported = 0;

  // 1. Fetch Page Profile & Contact Details
  try {
    const infoUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(fb.pageId)}?fields=name,about,phone,emails,website,single_line_address,fan_count&access_token=${encodeURIComponent(fb.accessToken)}`;
    const infoRes = await fetch(infoUrl, { signal: AbortSignal.timeout(8000) });
    if (infoRes.ok) {
      const info = (await infoRes.json()) as {
        name?: string;
        about?: string;
        phone?: string;
        emails?: string[];
        website?: string;
        single_line_address?: string;
        fan_count?: number;
      };
      pageName = info.name?.trim() || pageName;
      phone = info.phone?.trim() || null;
      email = info.emails?.[0]?.trim() || null;
      address = info.single_line_address?.trim() || null;
      website = info.website?.trim() || null;
      aboutText = info.about?.trim() || "";
      pageInfoSynced = true;
    }
  } catch {
    // Non-fatal
  }

  // 2. Fetch Recent Page Posts (for authentic Brand Voice & contact footer extraction)
  const postBlocks: string[] = [];
  try {
    const postsUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(fb.pageId)}/posts?fields=message,created_time,permalink_url&limit=10&access_token=${encodeURIComponent(fb.accessToken)}`;
    const postsRes = await fetch(postsUrl, {
      signal: AbortSignal.timeout(8000),
    });
    if (postsRes.ok) {
      const postsJson = (await postsRes.json()) as {
        data?: Array<{
          message?: string;
          created_time?: string;
          permalink_url?: string;
        }>;
      };
      for (const p of postsJson.data ?? []) {
        const msg = p.message?.trim();
        if (!msg) continue;
        // Also salvage phone number from historical posts if Page profile phone field is empty
        if (!phone) {
          const m = /(?:0\d{2,3}[\s.-]?\d{3}[\s.-]?\d{3,4}|\+84[\s.-]?\d{8,10})/.exec(
            msg,
          );
          if (m) phone = m[0];
        }
        postBlocks.push(
          `[${(p.created_time ?? "").slice(0, 10)}] ${msg.slice(0, 650)}`,
        );
      }
      postsImported = postBlocks.length;
    }
  } catch {
    // Non-fatal
  }

  // 3. Upsert Page Info + Historical Posts into Company Core Knowledge Base & Brand Profile
  if (pageInfoSynced || postsImported > 0) {
    const contactLines = [
      `Trang Facebook chính thức: ${pageName} (Page ID: ${fb.pageId})`,
      website ? `🌐 Website: ${website}` : null,
      phone ? `📞 Hotline/Zalo: ${phone}` : null,
      email ? `📧 Email: ${email}` : null,
      address ? `📍 Địa chỉ: ${address}` : null,
      aboutText ? `Giới thiệu Page: ${aboutText}` : null,
    ].filter(Boolean);

    const docContent = [
      "=== THÔNG TIN LIÊN HỆ CHÍNH THỨC TỪ FACEBOOK PAGE ===",
      ...contactLines,
      postBlocks.length > 0
        ? `\n=== MẪU ${postBlocks.length} BÀI ĐĂNG GẦN NHẤT TRÊN FACEBOOK PAGE (HỌC GIỌNG VĂN & CHÂN BÀI) ===\n${postBlocks.join("\n\n---\n\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const coreKb = await kbService.ensureNamedKnowledgeBase(workspaceId, {
      slug: "company-core-knowledge",
      name: "Tri thức Cốt lõi Doanh nghiệp",
      category: "company",
      description:
        "Tài liệu chính thức của doanh nghiệp, bảng giá, thông tin liên hệ và bản đồng bộ từ Website & Facebook Page.",
    });

    await kbService.upsertKnowledgeDocument(
      actor,
      workspaceId,
      {
        knowledgeBaseId: coreKb.id,
        title: `[Facebook Page Sync] ${pageName}`,
        sourceType: "website_import",
        content: docContent,
        tags: ["facebook-page", "contact-info", "auto-sync"],
        scope: "global",
        trustTier: "curated",
        confidenceScore: 95,
        sourceKey: `facebook-page:${fb.pageId}`,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      correlationId,
    );

    // Enrich Brand Profile contact block so every Agent immediately sees phone/address/website
    const contactFooter = contactLines.slice(1, 5).join(" | ");
    if (contactFooter) {
      const [existingBrand] = await db
        .select()
        .from(brands)
        .where(eq(brands.workspaceId, workspaceId))
        .limit(1);
      if (existingBrand) {
        const currentPolicy = existingBrand.customerCarePolicy || "";
        const marker = "Thông tin liên hệ chính thức:";
        const nextPolicy = currentPolicy.includes(marker)
          ? currentPolicy.replace(
              /Thông tin liên hệ chính thức:[^\n]*/,
              `${marker} ${contactFooter}`,
            )
          : currentPolicy
            ? `${currentPolicy}\n${marker} ${contactFooter}`
            : `${marker} ${contactFooter}`;
        await db
          .update(brands)
          .set({
            customerCarePolicy: nextPolicy,
            websiteUrl: existingBrand.websiteUrl || website,
            updatedAt: new Date(),
          })
          .where(eq(brands.id, existingBrand.id));
      }
    }
  }

  // 4. Sync Facebook Messenger Conversations into CRM Leads + Conversations + Messages
  let leadsCreated = 0;
  let leadsUpdated = 0;
  let messagesImported = 0;
  let inboxWarning: string | null = null;

  try {
    const convUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(fb.pageId)}/conversations?platform=messenger&fields=id,updated_time,participants,messages.limit(12){id,message,from,created_time}&limit=15&access_token=${encodeURIComponent(fb.accessToken)}`;
    const convRes = await fetch(convUrl, { signal: AbortSignal.timeout(10000) });
    if (!convRes.ok) {
      const errBody = await convRes.text().catch(() => "");
      const isTokenExpired =
        errBody.includes('"code":190') ||
        errBody.includes("OAuthException") ||
        errBody.includes("logged out") ||
        errBody.includes("Session has expired");

      if (isTokenExpired) {
        inboxWarning =
          "Token Facebook đã hết hạn hoặc bị đăng xuất (Meta Error 190). Hãy vào Kênh Kết nối -> Xoay vòng Token để dán Page Access Token mới!";
        await db
          .update(platformIntegrations)
          .set({
            healthStatus: "expired",
            lastHealthError: inboxWarning,
            updatedAt: new Date(),
          })
          .where(eq(platformIntegrations.id, fb.integrationId));
      } else {
        inboxWarning =
          errBody.includes("pages_messaging") || convRes.status === 400 || convRes.status === 403
            ? "Chưa thể đọc Inbox Messenger — hãy đảm bảo Page Access Token đã cấp quyền 'pages_messaging' trong app Meta."
            : `Meta Conversations API trả về HTTP ${convRes.status}.`;
      }
    } else {
      const convJson = (await convRes.json()) as {
        data?: Array<{
          id: string;
          updated_time?: string;
          participants?: { data?: Array<{ id: string; name?: string }> };
          messages?: {
            data?: Array<{
              id: string;
              message?: string;
              from?: { id: string; name?: string };
              created_time?: string;
            }>;
          };
        }>;
      };

      const existingLeads = await db
        .select()
        .from(leads)
        .where(eq(leads.workspaceId, workspaceId))
        .limit(500);

      const leadByPsid = new Map<string, (typeof existingLeads)[number]>();
      for (const l of existingLeads) {
        const psidTag = (l.tags ?? []).find((t) => t.startsWith("fb_psid:"));
        if (psidTag) {
          leadByPsid.set(psidTag.slice("fb_psid:".length), l);
        }
      }

      for (const thread of convJson.data ?? []) {
        const msgs = (thread.messages?.data ?? [])
          .filter((m) => typeof m.message === "string" && m.message.trim().length > 0)
          .reverse(); // chronological order
        if (msgs.length === 0) continue;

        const participant = (thread.participants?.data ?? []).find(
          (p) => p.id !== fb.pageId,
        );
        const psid = participant?.id;
        if (!psid) continue;
        const customerName = participant.name?.trim() || `Khách Facebook ${psid.slice(-4)}`;

        const customerMsgs = msgs.filter((m) => m.from?.id !== fb.pageId);
        const latestCustomerMsg =
          customerMsgs[customerMsgs.length - 1]?.message?.trim() ??
          msgs[msgs.length - 1]?.message?.trim() ??
          "";

        let lead = leadByPsid.get(psid);
        const now = new Date();
        const threadUpdatedAt = thread.updated_time
          ? new Date(thread.updated_time)
          : now;
        const scoring = computeDeterministicLeadScore({
          needSummary: customerMsgs
            .slice(-3)
            .map((m) => (m.message ?? "").slice(0, 120))
            .join(" | ") || latestCustomerMsg.slice(0, 300),
        });

        if (!lead) {
          const leadId = crypto.randomUUID();
          const [createdLead] = await db
            .insert(leads)
            .values({
              id: leadId,
              workspaceId,
              fullName: customerName,
              source: "facebook",
              stage: "new",
              score: scoring.score,
              qualificationTier: scoring.qualificationTier,
              needSummary: latestCustomerMsg.slice(0, 400),
              requiresHumanHandoff: scoring.requiresHumanHandoff,
              handoffReason: scoring.handoffReason,
              tags: [`fb_psid:${psid}`, "facebook_messenger"],
              createdByUserId: actor.type === "user" ? actor.userId : null,
              createdAt: threadUpdatedAt,
              updatedAt: threadUpdatedAt,
            })
            .returning();
          lead = createdLead!;
          leadByPsid.set(psid, lead);
          leadsCreated++;
        } else {
          const nextSummary = latestCustomerMsg.slice(0, 400) || lead.needSummary;
          if (
            nextSummary !== lead.needSummary ||
            threadUpdatedAt.getTime() > lead.updatedAt.getTime()
          ) {
            await db
              .update(leads)
              .set({
                needSummary: nextSummary,
                updatedAt: threadUpdatedAt,
              })
              .where(eq(leads.id, lead.id));
            leadsUpdated++;
          }
        }

        // Find or create Messenger conversation for this lead
        const existingConvs = await db
          .select()
          .from(conversations)
          .where(
            and(
              eq(conversations.workspaceId, workspaceId),
              eq(conversations.leadId, lead.id),
              eq(conversations.channel, "facebook_messenger"),
            ),
          )
          .limit(1);

        let conv = existingConvs[0];
        if (!conv) {
          const [createdConv] = await db
            .insert(conversations)
            .values({
              id: crypto.randomUUID(),
              workspaceId,
              leadId: lead.id,
              channel: "facebook_messenger",
              subject: `Facebook Messenger — ${customerName}`,
              status: "open",
              lastMessageAt: thread.updated_time
                ? new Date(thread.updated_time)
                : now,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          conv = createdConv!;
        }

        const existingMessages = await db
          .select({ metadata: conversationMessages.metadata })
          .from(conversationMessages)
          .where(
            and(
              eq(conversationMessages.workspaceId, workspaceId),
              eq(conversationMessages.conversationId, conv.id),
            ),
          );
        const existingFbIds = new Set(
          existingMessages
            .map((m) =>
              typeof m.metadata?.fbMessageId === "string"
                ? m.metadata.fbMessageId
                : null,
            )
            .filter((id): id is string => Boolean(id)),
        );

        let latestInsertedAt: Date | null = null;
        for (const m of msgs) {
          if (existingFbIds.has(m.id)) continue;
          const fromPage = m.from?.id === fb.pageId;
          const msgTime = m.created_time ? new Date(m.created_time) : now;
          await db.insert(conversationMessages).values({
            id: crypto.randomUUID(),
            workspaceId,
            conversationId: conv.id,
            senderType: fromPage ? "human_agent" : "customer",
            senderId: m.from?.id ?? null,
            body: (m.message ?? "").trim().slice(0, 4000),
            approvalStatus: "not_required",
            metadata: {
              fbMessageId: m.id,
              fbPsid: psid,
              fbPageId: fb.pageId,
            },
            createdAt: msgTime,
          });
          messagesImported++;
          if (!latestInsertedAt || msgTime > latestInsertedAt) {
            latestInsertedAt = msgTime;
          }
        }

        if (latestInsertedAt) {
          await db
            .update(conversations)
            .set({ lastMessageAt: latestInsertedAt, updatedAt: now })
            .where(eq(conversations.id, conv.id));
        }
      }
    }
  } catch (err) {
    inboxWarning =
      err instanceof Error
        ? err.message
        : "Lỗi kết nối khi đồng bộ Inbox Messenger.";
  }

  await recordAuditLog({
    workspaceId,
    actorType: actor.type,
    actorId: actor.type === "user" ? actor.userId : actor.serviceAccountId,
    action: "integrations.facebook_synced",
    resourceType: "platform_integration",
    resourceId: fb.integrationId,
    correlationId,
    ipAddress: actor.ipAddress,
    metadata: {
      pageId: fb.pageId,
      postsImported,
      leadsCreated,
      leadsUpdated,
      messagesImported,
      hasInboxWarning: Boolean(inboxWarning),
    },
  });

  return {
    pageId: fb.pageId,
    pageName,
    pageInfoSynced,
    contactInfoFound: { phone, email, address, website },
    postsImported,
    leadsCreated,
    leadsUpdated,
    messagesImported,
    inboxWarning,
  };
}

/**
 * Human-approved Facebook Messenger Send API:
 * Sends a single reviewed reply to a synced Facebook Lead's PSID and logs it in CRM + Audit Log.
 */
export async function sendApprovedFacebookMessengerReply(params: {
  workspaceId: string;
  leadId: string;
  conversationId: string;
  messageText: string;
  draftMessageId?: string;
  actor: RequestActor;
  correlationId: string;
}): Promise<{ fbMessageId: string | null; recipientPsid: string }> {
  const { workspaceId, leadId, conversationId, messageText, draftMessageId, actor, correlationId } =
    params;
  const trimmed = messageText.trim();
  if (!trimmed) {
    throw new ValidationError("Nội dung tin nhắn không được để trống.");
  }

  const db = getDb();
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, leadId)))
    .limit(1);
  if (!lead) {
    throw new NotFoundError("Không tìm thấy khách hàng trong workspace này.");
  }

  const psidTag = (lead.tags ?? []).find((t) => t.startsWith("fb_psid:"));
  if (!psidTag) {
    throw new ValidationError(
      "Khách hàng này chưa có Facebook PSID (cần được đồng bộ từ Facebook Messenger Inbox).",
    );
  }
  const recipientPsid = psidTag.slice("fb_psid:".length);

  const fb = await getActiveFacebookLivePage(workspaceId);
  const sendUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(fb.pageId)}/messages?access_token=${encodeURIComponent(fb.accessToken)}`;
  const res = await fetch(sendUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: { id: recipientPsid },
      messaging_type: "RESPONSE",
      message: { text: trimmed.slice(0, 1900) },
    }),
    signal: AbortSignal.timeout(10000),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new ValidationError(
      `Meta Messenger API từ chối gửi tin nhắn (HTTP ${res.status}): ${rawText.slice(0, 220)}`,
    );
  }

  let fbMessageId: string | null = null;
  try {
    const parsed = JSON.parse(rawText) as { message_id?: string };
    fbMessageId = parsed.message_id ?? null;
  } catch {
    // ignore
  }

  const now = new Date();
  if (draftMessageId) {
    await db
      .update(conversationMessages)
      .set({
        approvalStatus: "logged_sent",
        reviewedByUserId: actor.type === "user" ? actor.userId : null,
        reviewedAt: now,
        metadata: {
          sentViaMessenger: true,
          fbMessageId,
          fbPsid: recipientPsid,
        },
      })
      .where(
        and(
          eq(conversationMessages.workspaceId, workspaceId),
          eq(conversationMessages.id, draftMessageId),
        ),
      );
  } else {
    await db.insert(conversationMessages).values({
      id: crypto.randomUUID(),
      workspaceId,
      conversationId,
      senderType: "human_agent",
      senderId: actor.type === "user" ? actor.userId : actor.serviceAccountId,
      body: trimmed,
      approvalStatus: "logged_sent",
      metadata: {
        sentViaMessenger: true,
        fbMessageId,
        fbPsid: recipientPsid,
      },
      reviewedByUserId: actor.type === "user" ? actor.userId : null,
      reviewedAt: now,
      createdAt: now,
    });
  }

  await db
    .update(leads)
    .set({ lastContactedAt: now, updatedAt: now })
    .where(eq(leads.id, lead.id));

  await recordAuditLog({
    workspaceId,
    actorType: actor.type,
    actorId: actor.type === "user" ? actor.userId : actor.serviceAccountId,
    action: "crm.messenger_reply_sent",
    resourceType: "lead",
    resourceId: lead.id,
    correlationId,
    ipAddress: actor.ipAddress,
    metadata: {
      conversationId,
      fbMessageId,
      draftMessageId: draftMessageId ?? null,
    },
  });

  return { fbMessageId, recipientPsid };
}
