import crypto from "crypto";
import { NextResponse } from "next/server";
import { extractCorrelationId } from "@/core/errors/api-response";
import {
  findFacebookIntegrationByPageId,
  processIncomingFacebookMessageAndReply,
  verifyFacebookWebhookToken,
} from "@/modules/integrations/messenger-auto-reply";
import type { ServiceActor } from "@/types/auth";

export const dynamic = "force-dynamic";

function verifyMetaSignature(rawBody: string, headerSig: string | null): boolean {
  const appSecret = process.env.FACEBOOK_APP_SECRET?.trim();
  if (!appSecret) {
    return process.env.NODE_ENV === "test";
  }
  if (!headerSig || !headerSig.startsWith("sha256=")) return false;

  const expected =
    "sha256=" +
    crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(headerSig, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * GET /api/webhooks/facebook
 * Meta Graph Webhook verification handshake (`hub.mode=subscribe`).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";

  if (mode === "subscribe" && token && (await verifyFacebookWebhookToken(token))) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  return NextResponse.json(
    { success: false, error: "Webhook verification failed" },
    { status: 403 },
  );
}

interface MetaMessagingEvent {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
  };
}

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    messaging?: MetaMessagingEvent[];
  }>;
}

/**
 * POST /api/webhooks/facebook
 * Receives real-time Messenger messages from Meta and routes each to its owning Business,
 * triggering AI Sales / CSKH auto-reply when enabled on that Page.
 */
export async function POST(request: Request) {
  const correlationId = extractCorrelationId(request);
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  if (!verifyMetaSignature(rawBody, signature)) {
    return NextResponse.json(
      { success: false, error: "Invalid Meta webhook signature" },
      { status: 401 },
    );
  }

  let payload: MetaWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as MetaWebhookPayload;
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON payload" },
      { status: 400 },
    );
  }

  if (payload.object !== "page" || !Array.isArray(payload.entry)) {
    return NextResponse.json({ received: true, processed: 0 }, { status: 200 });
  }

  const webhookActor: ServiceActor = {
    type: "service",
    serviceAccountId: "system:facebook-webhook",
    serviceAccountName: "Meta Messenger Webhook",
    workspaceId: "",
    scopes: ["agents:execute", "leads:read", "leads:manage"],
    ipAddress: "meta-webhook",
  };

  let processed = 0;

  for (const entry of payload.entry) {
    const pageId = entry.id?.trim();
    if (!pageId || !Array.isArray(entry.messaging)) continue;

    const integration = await findFacebookIntegrationByPageId(pageId);
    if (!integration) continue;

    const scopedActor: ServiceActor = {
      ...webhookActor,
      workspaceId: integration.workspaceId,
    };

    for (const event of entry.messaging) {
      if (event.message?.is_echo) continue;
      const psid = event.sender?.id?.trim();
      const text = event.message?.text?.trim();
      if (!psid || !text || psid === pageId) continue;

      await processIncomingFacebookMessageAndReply({
        workspaceId: integration.workspaceId,
        psid,
        messageText: text,
        fbMessageId: event.message?.mid,
        actor: scopedActor,
        correlationId,
      }).catch(() => {});

      processed++;
    }
  }

  return NextResponse.json(
    { received: true, processed, correlationId },
    { status: 200 },
  );
}
