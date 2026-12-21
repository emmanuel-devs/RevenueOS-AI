import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getClaims: vi.fn(),
  membershipLimit: vi.fn(),
  outboxLimit: vi.fn(),
  eventIn: vi.fn(),
  replayRpc: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getClaims: mocks.getClaims },
    from: (table: string) => {
      if (table === "memberships") {
        const builder = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          order: vi.fn(() => builder),
          limit: mocks.membershipLimit,
        };
        return builder;
      }

      if (table === "event_outbox") {
        const builder = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          order: vi.fn(() => builder),
          limit: mocks.outboxLimit,
        };
        return builder;
      }

      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn(() => builder),
        in: mocks.eventIn,
      };
      return builder;
    },
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    rpc: mocks.replayRpc,
  })),
}));

import { GET, POST } from "./route";

// Explicit handler signatures prevent Vitest mock inference from widening responses.
const getDeadLetters = GET as () => Promise<Response>;
const postDeadLetter = POST as (request: Request) => Promise<Response>;

const ownerMembership = [{ organization_id: "org-trusted", role: "owner" }];
const validOutboxId = "a12b3456-7890-4123-8123-123456789abc";

function request(body?: unknown) {
  return new Request("http://localhost/api/events/dead-letters", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

describe("/api/events/dead-letters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
    mocks.membershipLimit.mockResolvedValue({ data: ownerMembership, error: null });
    mocks.outboxLimit.mockResolvedValue({
      data: [{
        id: validOutboxId,
        event_id: "event-1",
        attempt_count: 5,
        last_error_code: "n8n_unavailable",
        replay_count: 0,
        created_at: "2026-12-20T12:00:00.000Z",
        updated_at: "2026-12-20T12:00:00.000Z",
      }],
      error: null,
    });
    mocks.eventIn.mockResolvedValue({
      data: [{ id: "event-1", event_type: "whatsapp.message", source_system: "whatsapp", occurred_at: "2026-12-20T12:00:00.000Z" }],
      error: null,
    });
    mocks.replayRpc.mockResolvedValue({ data: true, error: null });
  });

  it("rejects unauthenticated queue inspection", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: null }, error: new Error("no session") });
    expect((await getDeadLetters()).status).toBe(401);
  });

  it("rejects ordinary members before reading the queue", async () => {
    mocks.membershipLimit.mockResolvedValue({ data: [{ organization_id: "org-trusted", role: "operator" }], error: null });
    expect((await getDeadLetters()).status).toBe(403);
    expect(mocks.outboxLimit).not.toHaveBeenCalled();
  });

  it("lists only the authenticated workspace's dead-letter metadata", async () => {
    const response = await getDeadLetters();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.records).toHaveLength(1);
    expect(body.records[0].event.event_type).toBe("whatsapp.message");
    expect(mocks.outboxLimit).toHaveBeenCalled();
  });

  it("rejects malformed replay identifiers", async () => {
    const response = await postDeadLetter(request({ outboxId: "not-a-uuid" }));
    expect(response.status).toBe(400);
    expect(mocks.replayRpc).not.toHaveBeenCalled();
  });

  it("passes only server-derived tenant and actor identity to the atomic replay RPC", async () => {
    const response = await postDeadLetter(request({ outboxId: validOutboxId, organizationId: "attacker-org", actorUserId: "attacker" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accepted: true, outboxId: validOutboxId });
    expect(mocks.replayRpc).toHaveBeenCalledWith("replay_dead_letter_event", {
      p_organization_id: "org-trusted",
      p_outbox_id: validOutboxId,
      p_actor_user_id: "user-1",
    });
  });

  it("returns conflict when the row is no longer dead-lettered", async () => {
    mocks.replayRpc.mockResolvedValue({ data: false, error: null });
    expect((await postDeadLetter(request({ outboxId: validOutboxId }))).status).toBe(409);
  });

  it("does not expose database errors", async () => {
    mocks.replayRpc.mockResolvedValue({ data: null, error: new Error("private database detail") });
    const response = await postDeadLetter(request({ outboxId: validOutboxId }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "replay_unavailable" });
  });
});
