import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(),
}));

import { createAdminClient } from "@/lib/supabase/admin";
import { POST } from "./route";

const secret = "test-secret-that-is-at-least-32-characters-long";
const storedEvent = {
  id: "11111111-1111-4111-8111-111111111111",
  organization_id: "22222222-2222-4222-8222-222222222222",
  idempotency_key: "whatsapp:wamid.123",
  event_type: "whatsapp.message_received",
  event_version: 1,
  source_system: "whatsapp",
  source_event_id: "wamid.123",
  correlation_id: "33333333-3333-4333-8333-333333333333",
};

const envelope = {
  event_id: storedEvent.id,
  event_type: storedEvent.event_type,
  event_version: 1,
  occurred_at: "2026-12-20T08:00:00.000Z",
  organization_id: storedEvent.organization_id,
  correlation_id: storedEvent.correlation_id,
  idempotency_key: storedEvent.idempotency_key,
  source: { system: "whatsapp", provider_event_id: "wamid.123" },
  data: { text: "Hello" },
};

function signedRequest(overrides?: {
  body?: unknown;
  timestamp?: string;
  signature?: string;
  eventId?: string;
  idempotencyKey?: string;
}) {
  const timestamp = overrides?.timestamp ?? Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify(overrides?.body ?? envelope);
  const signature = overrides?.signature ??
    `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;

  return new Request("http://localhost/api/internal/events/receive", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-revenueos-timestamp": timestamp,
      "x-revenueos-signature": signature,
      "x-revenueos-event-id": overrides?.eventId ?? envelope.event_id,
      "idempotency-key": overrides?.idempotencyKey ?? envelope.idempotency_key,
    },
    body,
  });
}

function setup(options?: {
  event?: typeof storedEvent | null;
  existingInbox?: { id: string } | null;
  eventError?: boolean;
  inboxError?: boolean;
  insertError?: boolean;
}) {
  const inboxUpsert = vi.fn(() => ({
    select: vi.fn(async () => ({
      data: options?.insertError ? null : options?.existingInbox ? [] : [{ id: "inbox-new" }],
      error: options?.insertError ? { message: "write failed" } : null,
    })),
  }));

  const eventQuery = {
    select: vi.fn(() => eventQuery),
    eq: vi.fn(() => eventQuery),
    maybeSingle: vi.fn(async () => ({
      data: options?.eventError ? null : options?.event === undefined ? storedEvent : options.event,
      error: options?.eventError ? { message: "read failed" } : null,
    })),
  };

  const inboxQuery = {
    select: vi.fn(() => inboxQuery),
    eq: vi.fn(() => inboxQuery),
    maybeSingle: vi.fn(async () => ({
      data: options?.inboxError ? null : options?.existingInbox ?? null,
      error: options?.inboxError ? { message: "read failed" } : null,
    })),
    upsert: inboxUpsert,
  };

  const from = vi.fn((table: string) => {
    if (table === "integration_events") return eventQuery;
    if (table === "event_inbox") return inboxQuery;
    throw new Error(`Unexpected table: ${table}`);
  });

  vi.mocked(createAdminClient).mockReturnValue({ from } as never);
  return { from, inboxUpsert };
}

describe("POST /api/internal/events/receive", () => {
  beforeEach(() => {
    vi.stubEnv("N8N_EVENT_WEBHOOK_SECRET", secret);
    vi.mocked(createAdminClient).mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects an invalid signature before database access", async () => {
    const response = await POST(signedRequest({ signature: `sha256=${"0".repeat(64)}` }));
    expect(response.status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects a stale timestamp before database access", async () => {
    const stale = (Math.floor(Date.now() / 1000) - 600).toString();
    const response = await POST(signedRequest({ timestamp: stale }));
    expect(response.status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects mismatched identity headers", async () => {
    const response = await POST(signedRequest({ eventId: "different-event" }));
    expect(response.status).toBe(400);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects an event envelope that differs from the canonical stored event", async () => {
    setup();
    const response = await POST(signedRequest({
      body: { ...envelope, organization_id: "44444444-4444-4444-8444-444444444444" },
    }));
    expect(response.status).toBe(409);
  });

  it("persists a first receipt idempotently", async () => {
    const { inboxUpsert } = setup();
    const response = await POST(signedRequest());
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(body).toMatchObject({
      accepted: true,
      duplicate: false,
      event_id: storedEvent.id,
      status: "received",
    });
    expect(inboxUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        organization_id: storedEvent.organization_id,
        event_id: storedEvent.id,
        consumer_name: "revenueos-n8n-event-receiver",
        idempotency_key: storedEvent.idempotency_key,
      }),
      expect.objectContaining({
        onConflict: "organization_id,consumer_name,event_id",
        ignoreDuplicates: true,
      }),
    );
  });

  it("returns an accepted no-op for a previously received event", async () => {
    const { inboxUpsert } = setup({ existingInbox: { id: "inbox-1" } });
    const response = await POST(signedRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ accepted: true, duplicate: true, status: "already_received" });
    expect(inboxUpsert).not.toHaveBeenCalled();
  });

  it("fails closed when the canonical event cannot be found", async () => {
    setup({ event: null });
    const response = await POST(signedRequest());
    expect(response.status).toBe(404);
  });

  it("returns a retryable failure when receipt persistence fails", async () => {
    setup({ insertError: true });
    const response = await POST(signedRequest());
    expect(response.status).toBe(503);
  });
});
