import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(),
}));

import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchOutboxBatch } from "./outbox-dispatcher";

const claimedEvent = {
  outbox_id: "outbox-1",
  lease_token: "lease-1",
  organization_id: "org-1",
  event_id: "event-1",
  attempt_count: 1,
  event_type: "whatsapp.message_received",
  event_version: 1,
  source_system: "whatsapp",
  source_event_id: "wamid.1",
  idempotency_key: "whatsapp:wamid.1",
  correlation_id: "00000000-0000-4000-8000-000000000001",
  occurred_at: "2026-12-20T08:00:00.000Z",
  event_payload: { text: "Hello" },
};

function setupClient(options?: {
  claimError?: boolean;
  completeResult?: boolean;
  failStatus?: string;
}) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "claim_event_outbox") {
      return options?.claimError
        ? { data: null, error: { message: "database unavailable" } }
        : { data: [claimedEvent], error: null };
    }
    if (name === "complete_event_outbox") {
      return { data: options?.completeResult ?? true, error: null };
    }
    if (name === "fail_event_outbox") {
      return { data: options?.failStatus ?? "pending", error: null };
    }
    return { data: null, error: { message: "unexpected rpc" } };
  });
  const insert = vi.fn(async () => ({ data: null, error: null }));
  const upsert = vi.fn(async () => ({ data: null, error: null }));
  const from = vi.fn(() => ({ insert, upsert }));
  vi.mocked(createAdminClient).mockReturnValue({ rpc, from } as never);
  return { rpc, insert, upsert };
}

describe("dispatchOutboxBatch", () => {
  beforeEach(() => {
    vi.stubEnv("N8N_EVENT_WEBHOOK_URL", "https://automation.example.test/webhook/revenueos");
    vi.stubEnv("N8N_EVENT_WEBHOOK_SECRET", "test-secret-that-is-at-least-32-characters-long");
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does not access the database when dispatcher configuration is missing", async () => {
    vi.stubEnv("N8N_EVENT_WEBHOOK_SECRET", "");

    const result = await dispatchOutboxBatch();

    expect(result.configurationError).toBe("dispatcher_not_configured");
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("claims, signs and delivers an event, then completes its fenced lease", async () => {
    const { rpc, insert, upsert } = setupClient();
    vi.mocked(fetch).mockResolvedValue(new Response("accepted", { status: 202 }));

    const result = await dispatchOutboxBatch(10);

    expect(result).toEqual({
      claimed: 1,
      delivered: 1,
      retried: 0,
      deadLettered: 0,
      leaseLost: 0,
    });
    expect(rpc).toHaveBeenCalledWith("claim_event_outbox", {
      p_limit: 10,
      p_lease_seconds: 300,
    });
    expect(fetch).toHaveBeenCalledOnce();
    const request = vi.mocked(fetch).mock.calls[0];
    const headers = new Headers(request[1]?.headers);
    expect(headers.get("x-revenueos-signature")).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(headers.get("x-revenueos-event-id")).toBe("event-1");
    expect(rpc).toHaveBeenCalledWith("complete_event_outbox", {
      p_outbox_id: "outbox-1",
      p_lease_token: "lease-1",
    });
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      organization_id: "org-1",
      event_id: "event-1",
      workflow_name: "revenueos-event-ingress",
      status: "accepted",
    }), { onConflict: "organization_id,event_id", ignoreDuplicates: true });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      organization_id: "org-1",
      event_id: "event-1",
      status: "queued",
    }));
  });

  it("schedules a retry after a non-success response", async () => {
    const { rpc } = setupClient();
    vi.mocked(fetch).mockResolvedValue(new Response("unavailable", { status: 503 }));

    const result = await dispatchOutboxBatch();

    expect(result.retried).toBe(1);
    expect(rpc).toHaveBeenCalledWith("fail_event_outbox", {
      p_outbox_id: "outbox-1",
      p_lease_token: "lease-1",
      p_error_code: "n8n_server_error",
    });
  });

  it("counts a delivery as dead-lettered when retry limit is reached", async () => {
    const { rpc } = setupClient({ failStatus: "dead_letter" });
    vi.mocked(fetch).mockResolvedValue(new Response("bad request", { status: 400 }));

    const result = await dispatchOutboxBatch();

    expect(result.deadLettered).toBe(1);
    expect(rpc).toHaveBeenCalledWith("fail_event_outbox", expect.objectContaining({
      p_error_code: "n8n_rejected_event",
    }));
  });

  it("does not mark an event delivered when the lease has been lost", async () => {
    setupClient({ completeResult: false });
    vi.mocked(fetch).mockResolvedValue(new Response("accepted", { status: 202 }));

    const result = await dispatchOutboxBatch();

    expect(result.delivered).toBe(0);
    expect(result.leaseLost).toBe(1);
  });

  it("fails closed when the database cannot claim the outbox batch", async () => {
    setupClient({ claimError: true });

    await expect(dispatchOutboxBatch()).rejects.toThrow("Unable to claim event outbox batch");
    expect(fetch).not.toHaveBeenCalled();
  });
});
