import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getClaims: vi.fn(),
  membershipLimit: vi.fn(),
  auditRange: vi.fn(),
  membershipEq: vi.fn(),
  auditEq: vi.fn(),
  auditActionEq: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getClaims: mocks.getClaims },
    from: (table: string) => {
      if (table === "memberships") {
        const builder = {
          select: vi.fn(() => builder),
          eq: vi.fn((...args: unknown[]) => {
            mocks.membershipEq(...args);
            return builder;
          }),
          order: vi.fn(() => builder),
          limit: mocks.membershipLimit,
        };
        return builder;
      }

      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn((...args: unknown[]) => {
          if (args[0] === "organization_id") mocks.auditEq(...args);
          if (args[0] === "action") mocks.auditActionEq(...args);
          return builder;
        }),
        order: vi.fn(() => builder),
        range: mocks.auditRange,
      };
      return builder;
    },
  })),
}));

import { GET } from "./route";

const ownerMembership = [{ organization_id: "org-trusted", role: "owner" }];

function request(query = "") {
  return new Request(`http://localhost/api/events/audit${query}`);
}

describe("GET /api/events/audit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
    mocks.membershipLimit.mockResolvedValue({ data: ownerMembership, error: null });
    mocks.auditRange.mockResolvedValue({
      data: [{
        id: "audit-1",
        event_id: "event-1",
        outbox_id: "outbox-1",
        action: "delivered",
        outbox_status: "delivered",
        attempt_count: 1,
        error_code: null,
        occurred_at: "2026-12-20T12:00:00.000Z",
      }],
      error: null,
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("rejects unauthenticated callers before querying workspace data", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: null }, error: new Error("no session") });

    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(mocks.membershipLimit).not.toHaveBeenCalled();
    expect(mocks.auditRange).not.toHaveBeenCalled();
  });

  it("rejects a member role even if the caller has a workspace membership", async () => {
    mocks.membershipLimit.mockResolvedValue({
      data: [{ organization_id: "org-trusted", role: "member" }],
      error: null,
    });

    const response = await GET(request());

    expect(response.status).toBe(403);
    expect(mocks.auditRange).not.toHaveBeenCalled();
  });

  it("derives the tenant from membership and returns only safe audit fields", async () => {
    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.membershipEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(mocks.auditEq).toHaveBeenCalledWith("organization_id", "org-trusted");
    expect(body.records).toHaveLength(1);
    expect(body.records[0]).not.toHaveProperty("payload");
    expect(body.pagination).toEqual({
      limit: 25,
      offset: 0,
      hasMore: false,
      nextOffset: null,
    });
  });

  it("supports a validated action filter and bounded pagination", async () => {
    const response = await GET(request("?action=delivered&limit=10&offset=20"));

    expect(response.status).toBe(200);
    expect(mocks.auditActionEq).toHaveBeenCalledWith("action", "delivered");
    expect(mocks.auditRange).toHaveBeenCalledWith(20, 30);
  });

  it("rejects invalid actions and pagination", async () => {
    expect((await GET(request("?action=all"))).status).toBe(400);
    expect((await GET(request("?limit=1000"))).status).toBe(400);
  });

  it("fails safely when the audit query fails", async () => {
    mocks.auditRange.mockResolvedValue({ data: null, error: new Error("private database detail") });

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "audit_lookup_failed" });
  });
});
