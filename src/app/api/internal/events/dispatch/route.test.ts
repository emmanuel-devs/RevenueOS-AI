import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/integrations/outbox-dispatcher", () => ({
  dispatchOutboxBatch: vi.fn(),
}));

import { dispatchOutboxBatch } from "@/lib/integrations/outbox-dispatcher";
import { POST } from "./route";

const secret = "test-dispatch-secret-that-is-at-least-32-characters";

function request(token?: string) {
  return new Request("http://localhost/api/internal/events/dispatch", {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

describe("POST /api/internal/events/dispatch", () => {
  beforeEach(() => {
    vi.stubEnv("OUTBOX_DISPATCH_SECRET", secret);
    vi.mocked(dispatchOutboxBatch).mockReset();
    vi.mocked(dispatchOutboxBatch).mockResolvedValue({
      claimed: 2,
      delivered: 1,
      retried: 1,
      deadLettered: 0,
      leaseLost: 0,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed when the endpoint secret is missing", async () => {
    vi.stubEnv("OUTBOX_DISPATCH_SECRET", "");

    const response = await POST(request(secret));

    expect(response.status).toBe(503);
    expect(dispatchOutboxBatch).not.toHaveBeenCalled();
  });

  it("rejects requests without bearer authorization", async () => {
    const response = await POST(request());

    expect(response.status).toBe(401);
    expect(dispatchOutboxBatch).not.toHaveBeenCalled();
  });

  it("rejects an incorrect bearer secret", async () => {
    const response = await POST(request("incorrect-dispatch-secret"));

    expect(response.status).toBe(401);
    expect(dispatchOutboxBatch).not.toHaveBeenCalled();
  });

  it("runs one bounded batch for an authorized caller", async () => {
    const response = await POST(request(secret));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      accepted: true,
      claimed: 2,
      delivered: 1,
      retried: 1,
      deadLettered: 0,
      leaseLost: 0,
    });
    expect(dispatchOutboxBatch).toHaveBeenCalledOnce();
    expect(dispatchOutboxBatch).toHaveBeenCalledWith(20);
  });

  it("returns a configuration error without exposing internals", async () => {
    vi.mocked(dispatchOutboxBatch).mockResolvedValue({
      claimed: 0,
      delivered: 0,
      retried: 0,
      deadLettered: 0,
      leaseLost: 0,
      configurationError: "dispatcher_not_configured",
    });

    const response = await POST(request(secret));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      accepted: false,
      error: "dispatcher_not_configured",
    });
  });

  it("returns a safe failure when dispatch throws", async () => {
    vi.mocked(dispatchOutboxBatch).mockRejectedValue(new Error("sensitive database detail"));

    const response = await POST(request(secret));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      accepted: false,
      error: "dispatch_failed",
    });
  });
});
