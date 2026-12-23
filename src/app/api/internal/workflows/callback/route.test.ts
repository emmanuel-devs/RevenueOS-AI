import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { POST } from "./route";

const secret = "workflow-callback-secret-with-at-least-32-characters";
const eventId = "11111111-1111-4111-8111-111111111111";

function request(body: unknown, token = secret) {
  return new Request("http://localhost/api/internal/workflows/callback", {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}`, "content-type": "application/json" } : {},
    body: JSON.stringify(body),
  });
}

const validBody = {
  event_id: eventId,
  execution_id: "n8n-execution-123",
  workflow_name: "revenueos-event-ingress",
  status: "succeeded",
  started_at: "2026-12-23T04:00:00.000Z",
  finished_at: "2026-12-23T04:00:05.000Z",
};

function setup(result: string | null = "recorded", error = false) {
  const rpc = vi.fn(async () => ({ data: result, error: error ? { message: "database failure" } : null }));
  vi.mocked(createAdminClient).mockReturnValue({ rpc } as never);
  return rpc;
}

describe("POST /api/internal/workflows/callback", () => {
  beforeEach(() => {
    vi.stubEnv("N8N_WORKFLOW_CALLBACK_SECRET", secret);
    vi.mocked(createAdminClient).mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects a missing callback secret", async () => {
    vi.stubEnv("N8N_WORKFLOW_CALLBACK_SECRET", "");
    const response = await POST(request(validBody));
    expect(response.status).toBe(503);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects invalid bearer credentials before database access", async () => {
    const response = await POST(request(validBody, "wrong-secret"));
    expect(response.status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects malformed callback bodies", async () => {
    setup();
    const response = await POST(request({ ...validBody, status: "queued" }));
    expect(response.status).toBe(400);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("records a successful terminal callback", async () => {
    const rpc = setup("recorded");
    const response = await POST(request(validBody));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ accepted: true, duplicate: false, status: "succeeded" });
    expect(rpc).toHaveBeenCalledWith("record_workflow_execution_callback", expect.objectContaining({
      p_event_id: eventId,
      p_execution_id: "n8n-execution-123",
      p_status: "succeeded",
    }));
  });

  it("acknowledges an idempotent duplicate callback", async () => {
    setup("duplicate");
    const response = await POST(request(validBody));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ accepted: true, duplicate: true });
  });

  it("rejects callbacks for unknown events", async () => {
    setup("event_not_found");
    const response = await POST(request(validBody));
    expect(response.status).toBe(404);
  });

  it("rejects a conflicting execution or terminal state", async () => {
    setup("terminal_state_conflict");
    const response = await POST(request(validBody));
    expect(response.status).toBe(409);
  });

  it("returns a safe failure when persistence fails", async () => {
    setup(null, true);
    const response = await POST(request(validBody));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ accepted: false, error: "callback_persistence_failed" });
  });
});
