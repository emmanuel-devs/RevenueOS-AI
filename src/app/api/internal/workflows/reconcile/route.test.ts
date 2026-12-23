import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { POST } from "./route";

const secret = "dispatch-secret-with-at-least-32-characters";

function request(token?: string) {
  return new Request("http://localhost/api/internal/workflows/reconcile", {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

function setup(result: number | null = 2, error = false) {
  const rpc = vi.fn(async () => ({ data: result, error: error ? { message: "database failure" } : null }));
  vi.mocked(createAdminClient).mockReturnValue({ rpc } as never);
  return rpc;
}

describe("POST /api/internal/workflows/reconcile", () => {
  beforeEach(() => {
    vi.stubEnv("OUTBOX_DISPATCH_SECRET", secret);
    vi.mocked(createAdminClient).mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("fails closed when the secret is missing", async () => {
    vi.stubEnv("OUTBOX_DISPATCH_SECRET", "");
    const response = await POST(request(secret));
    expect(response.status).toBe(503);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects unauthorized callers", async () => {
    setup();
    const response = await POST(request("wrong"));
    expect(response.status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("reconciles with the bounded fifteen-minute threshold", async () => {
    const rpc = setup(3);
    const response = await POST(request(secret));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accepted: true, timed_out: 3, timeout_minutes: 15 });
    expect(rpc).toHaveBeenCalledWith("reconcile_stale_workflow_executions", { p_timeout_minutes: 15 });
  });

  it("returns a safe error on database failure", async () => {
    setup(null, true);
    const response = await POST(request(secret));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ accepted: false, error: "reconciliation_failed" });
  });
});
