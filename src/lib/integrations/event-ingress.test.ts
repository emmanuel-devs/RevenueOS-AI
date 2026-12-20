import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(),
}));

import { createAdminClient } from "@/lib/supabase/admin";
import { acceptProviderEvent, type ProviderEventInput } from "./event-ingress";

const validInput: ProviderEventInput = {
  provider: "meta",
  providerAccountId: "business-account-123",
  eventType: "whatsapp.message_received",
  eventVersion: 1,
  sourceSystem: "whatsapp",
  sourceEventId: "wamid.123",
  sourceDedupeKey: "wamid.123",
  idempotencyKey: "whatsapp:wamid.123",
  payload: { message: "Hello" },
};

type QueryResult = {
  data: Record<string, string> | null;
  error: { code?: string; message?: string } | null;
};

function query(result: QueryResult) {
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => result),
    single: vi.fn(async () => result),
    insert: vi.fn(() => builder),
  };
  return builder;
}

function setupSupabase(options?: {
  integration?: QueryResult;
  inserted?: QueryResult;
  existing?: QueryResult;
}) {
  const integrationQuery = query(options?.integration ?? {
    data: { id: "connection-1", organization_id: "org-1", status: "connected" },
    error: null,
  });
  const insertQuery = query(options?.inserted ?? {
    data: { id: "event-1", organization_id: "org-1" },
    error: null,
  });
  const existingQuery = query(options?.existing ?? { data: null, error: null });

  const from = vi.fn((table: string) => {
    if (table === "integration_connections") return integrationQuery;
    if (insertQuery.insert.mock.calls.length === 0) return insertQuery;
    return existingQuery;
  });

  const client = { from };
  vi.mocked(createAdminClient).mockReturnValue(client as never);
  return { client, from, integrationQuery, insertQuery, existingQuery };
}

describe("acceptProviderEvent", () => {
  beforeEach(() => {
    vi.mocked(createAdminClient).mockReset();
  });

  it("rejects malformed events before accessing the privileged database client", async () => {
    const result = await acceptProviderEvent({
      ...validInput,
      eventType: "sales..created",
    });

    expect(result).toEqual({ accepted: false, code: "invalid_event" });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects payloads larger than 64 KiB", async () => {
    const result = await acceptProviderEvent({
      ...validInput,
      payload: { content: "x".repeat(65 * 1024) },
    });

    expect(result).toEqual({ accepted: false, code: "invalid_event" });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("does not accept events for an unknown provider account", async () => {
    setupSupabase({ integration: { data: null, error: null } });

    const result = await acceptProviderEvent(validInput);

    expect(result).toEqual({ accepted: false, code: "unknown_integration" });
  });

  it("does not accept events for a disconnected integration", async () => {
    setupSupabase({
      integration: {
        data: { id: "connection-1", organization_id: "org-1", status: "disconnected" },
        error: null,
      },
    });

    const result = await acceptProviderEvent(validInput);

    expect(result).toEqual({ accepted: false, code: "integration_disabled" });
  });

  it("persists an event using the organization resolved from the integration", async () => {
    const { insertQuery } = setupSupabase();

    const result = await acceptProviderEvent(validInput);

    expect(result).toEqual({
      accepted: true,
      duplicate: false,
      eventId: "event-1",
      organizationId: "org-1",
    });
    expect(insertQuery.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        organization_id: "org-1",
        integration_connection_id: "connection-1",
        event_type: "whatsapp.message_received",
        source_dedupe_key: "wamid.123",
        idempotency_key: "whatsapp:wamid.123",
      }),
    );
  });

  it("returns the existing event when the source dedupe key already exists", async () => {
    setupSupabase({
      inserted: { data: null, error: { code: "23505", message: "duplicate key" } },
      existing: { data: { id: "existing-event", organization_id: "org-1" }, error: null },
    });

    const result = await acceptProviderEvent(validInput);

    expect(result).toEqual({
      accepted: true,
      duplicate: true,
      eventId: "existing-event",
      organizationId: "org-1",
    });
  });

  it("returns a persistence failure when the insert fails and no duplicate exists", async () => {
    setupSupabase({
      inserted: { data: null, error: { code: "XX000", message: "database unavailable" } },
      existing: { data: null, error: null },
    });

    const result = await acceptProviderEvent(validInput);

    expect(result).toEqual({ accepted: false, code: "persistence_failed" });
  });
});
