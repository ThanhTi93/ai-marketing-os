import { afterEach, describe, expect, it } from "vitest";
import { GET as webhookGet, POST as webhookPost } from "@/app/api/webhooks/facebook/route";
import { updateIntegrationSchema } from "@/modules/integrations/schemas";

describe("Facebook Messenger Auto-Reply & Meta Webhook", () => {
  const originalVerifyToken = process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN;

  afterEach(() => {
    if (originalVerifyToken === undefined) {
      delete process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN;
    } else {
      process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN = originalVerifyToken;
    }
  });

  it("validates per-Page autoReply settings in updateIntegrationSchema", () => {
    const parsed = updateIntegrationSchema.parse({
      autoReplyEnabled: true,
      autoReplyAgentSlug: "sales-assistant",
      webhookVerifyToken: "amos-verify-1234",
    });
    expect(parsed.autoReplyEnabled).toBe(true);
    expect(parsed.autoReplyAgentSlug).toBe("sales-assistant");
    expect(parsed.webhookVerifyToken).toBe("amos-verify-1234");
  });

  it("verifies Meta Webhook GET handshake with matching verify_token and rejects mismatch", async () => {
    process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN = "secret-verify-token-99";

    const okReq = new Request(
      "http://localhost:3000/api/webhooks/facebook?hub.mode=subscribe&hub.verify_token=secret-verify-token-99&hub.challenge=123456789",
    );
    const okRes = await webhookGet(okReq);
    expect(okRes.status).toBe(200);
    expect(await okRes.text()).toBe("123456789");

    const badReq = new Request(
      "http://localhost:3000/api/webhooks/facebook?hub.mode=subscribe&hub.verify_token=wrong-token&hub.challenge=123456789",
    );
    const badRes = await webhookGet(badReq);
    expect(badRes.status).toBe(403);
  });

  it("ignores non-page or empty webhook payloads safely", async () => {
    const req = new Request("http://localhost:3000/api/webhooks/facebook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ object: "user", entry: [] }),
    });
    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { received: boolean; processed: number };
    expect(json.received).toBe(true);
    expect(json.processed).toBe(0);
  });
});
