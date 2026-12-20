import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

vi.mock("@/lib/integrations/event-ingress", () => ({
  acceptProviderEvent: vi.fn(),
}));

import { acceptProviderEvent } from "@/lib/integrations/event-ingress";
import { GET, POST } from "./route";

const appSecret = "test-meta-app-secret-that-is-at-least-32-characters";
const verifyToken = "test-whatsapp-verify-token-at-least-32-characters";
const payload = {
  object: "whatsapp_business_account",
  entry: [{
    id: "waba-123",
    changes: [{
      field: "messages",
      value: {
        messaging_product: "whatsapp",
        metadata: { display_phone_number: "+15550001111", phone_number_id: "phone-123" },
        messages: [{
          from: "15551234567",
          id: "wamid.test-123",
          timestamp: "1797768000",
          type: "text",
          text: { body: "Hello" },
        }],
        statuses: [{
          id: "wamid.outbound-123",
          status: "delivered",
          timestamp: "1797768001",
          recipient_id: "15551234567",
        }],
      },
    }],
  }],
};

function signedRequest(body: string, signatureOverride?: string) {
  const signature = signatureOverride ??
    `sha256=${createHmac("sha256", appSecret).update(Buffer.from(body, "utf8")).digest("hex")}`;
  return new Request("http://localhost/api/webhooks/whatsapp", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": signature },
    body,
  });
}

describe("WhatsApp webhook route", () => {
  beforeEach(() => {
    vi.stubEnv("META_APP_SECRET", appSecret);
    vi.stubEnv("WHATSAPP_WEBHOOK_VERIFY_TOKEN", verifyToken);
    vi.mocked(acceptProviderEvent).mockReset();
    vi.mocked(acceptProviderEvent).mockResolvedValue({
      accepted: true, duplicate: false, eventId: "event-1", organizationId: "org-1",
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("echoes the challenge as plain text for a valid verification handshake", async () => {
    const request = new Request(
      `http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${verifyToken}&hub.challenge=challenge-123`,
    );
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe("challenge-123");
  });

  it("rejects an invalid verification token", async () => {
    const request = new Request(
      "http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123",
    );
    expect((await GET(request)).status).toBe(403);
  });

  it("fails closed when the verification token is not configured", async () => {
    vi.stubEnv("WHATSAPP_WEBHOOK_VERIFY_TOKEN", "");
    expect((await GET(new Request("http://localhost/api/webhooks/whatsapp"))).status).toBe(503);
  });

  it("rejects an invalid signature before calling event ingress", async () => {
    const response = await POST(signedRequest(JSON.stringify(payload), `sha256=${"0".repeat(64)}`));
    expect(response.status).toBe(401);
    expect(acceptProviderEvent).not.toHaveBeenCalled();
  });

  it("persists each message and status using the phone number ID as the trusted account mapping", async () => {
    const response = await POST(signedRequest(JSON.stringify(payload)));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ accepted: true, accepted_count: 2, duplicate_count: 0 });
    expect(acceptProviderEvent).toHaveBeenCalledTimes(2);
    expect(acceptProviderEvent).toHaveBeenNthCalledWith(1, expect.objectContaining({
      provider: "whatsapp",
      providerAccountId: "phone-123",
      eventType: "whatsapp.message_received",
      sourceEventId: "wamid.test-123",
      idempotencyKey: "whatsapp:phone-123:message:wamid.test-123",
    }));
    expect(acceptProviderEvent).toHaveBeenNthCalledWith(2, expect.objectContaining({
      provider: "whatsapp",
      providerAccountId: "phone-123",
      eventType: "whatsapp.message_status_updated",
      sourceDedupeKey: "wamid.outbound-123:delivered:1797768001",
    }));
  });

  it("returns an accepted duplicate when the ingress service deduplicates a repeated message", async () => {
    vi.mocked(acceptProviderEvent).mockResolvedValue({
      accepted: true, duplicate: true, eventId: "event-existing", organizationId: "org-1",
    });
    const response = await POST(signedRequest(JSON.stringify(payload)));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ accepted: true, accepted_count: 0, duplicate_count: 2 });
  });

  it("rejects a malformed signed payload", async () => {
    const response = await POST(signedRequest(JSON.stringify({ object: "page", entry: [] })));
    expect(response.status).toBe(400);
    expect(acceptProviderEvent).not.toHaveBeenCalled();
  });

  it("returns a retryable response when persistence fails", async () => {
    vi.mocked(acceptProviderEvent).mockResolvedValue({
      accepted: false, code: "persistence_failed",
    });
    const response = await POST(signedRequest(JSON.stringify(payload)));
    expect(response.status).toBe(503);
  });

  it("ignores unsupported subscription fields without accepting them as business events", async () => {
    const unsupported = {
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "account_update", value: {} }] }],
    };
    const response = await POST(signedRequest(JSON.stringify(unsupported)));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ accepted: true, accepted_count: 0, ignored_count: 1 });
    expect(acceptProviderEvent).not.toHaveBeenCalled();
  });
});
