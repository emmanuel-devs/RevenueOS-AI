/**
 * RevenueOS AI — concurrent outbox claim integration test.
 *
 * Requires a trusted local .env.local containing:
 *   NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Run with Node's env-file support:
 *   node --env-file=.env.local scripts/test-outbox-concurrency.mjs
 *
 * This script refuses to run if the outbox is not empty. It creates one
 * disposable event, races two independent HTTP RPC requests, verifies that
 * exactly one worker claims it, then deletes the event and integration.
 * Never paste or commit the service-role key.
 */

const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const organizationId = "be5cf5b4-bc9a-447a-982f-6785dcd326a3";

if (!baseUrl || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local.");
  process.exit(1);
}

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  "Content-Type": "application/json",
};

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}/rest/v1/${path}`, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers ?? {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }
  if (!response.ok) {
    throw new Error(`Supabase HTTP ${response.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

function pass(name, detail) {
  console.log(`PASS  ${name} — ${detail}`);
}

async function main() {
  let connectionId;
  let eventId;
  let failed = false;

  try {
    const existing = await request(
      "event_outbox?select=id&limit=1",
      { method: "GET" },
    );
    if (!Array.isArray(existing) || existing.length !== 0) {
      throw new Error(
        "Safety stop: event_outbox is not empty. No test records were created. Inspect the outbox before retrying.",
      );
    }
    pass("Outbox safety precondition", "No existing outbox rows");

    const connectionRows = await request("integration_connections?select=id", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        organization_id: organizationId,
        provider: "test",
        provider_account_id: `concurrency-${crypto.randomUUID()}`,
        status: "connected",
        display_name: "Temporary outbox concurrency test",
      }),
    });
    connectionId = connectionRows?.[0]?.id;
    if (!connectionId) throw new Error("Temporary integration connection was not created");
    pass("Temporary integration", "Created in the existing test workspace");

    const eventRows = await request("integration_events?select=id", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        organization_id: organizationId,
        integration_connection_id: connectionId,
        event_type: "test.concurrent_claim",
        event_version: 1,
        source_system: "test",
        source_event_id: crypto.randomUUID(),
        source_dedupe_key: crypto.randomUUID(),
        idempotency_key: crypto.randomUUID(),
        payload: { test: true, purpose: "concurrent_outbox_claim" },
      }),
    });
    eventId = eventRows?.[0]?.id;
    if (!eventId) throw new Error("Test integration event was not created");
    pass("Test event and outbox", "Event inserted; transactional trigger created its outbox row");

    // Separate HTTP requests execute as independent database transactions.
    const [workerA, workerB] = await Promise.all([
      request("rpc/claim_event_outbox", {
        method: "POST",
        body: JSON.stringify({ p_limit: 1, p_lease_seconds: 300 }),
      }),
      request("rpc/claim_event_outbox", {
        method: "POST",
        body: JSON.stringify({ p_limit: 1, p_lease_seconds: 300 }),
      }),
    ]);

    if (!Array.isArray(workerA) || !Array.isArray(workerB)) {
      throw new Error("Claim RPC returned an unexpected response");
    }

    const claims = [
      ...workerA.map((row) => ({ worker: "A", ...row })),
      ...workerB.map((row) => ({ worker: "B", ...row })),
    ];
    const targetClaims = claims.filter((row) => row.event_id === eventId);
    const unexpectedClaims = claims.filter((row) => row.event_id !== eventId);

    if (targetClaims.length !== 1 || unexpectedClaims.length !== 0) {
      throw new Error(
        `Expected exactly one worker to claim the test event; received ${targetClaims.length} target claims and ${unexpectedClaims.length} unexpected claims.`,
      );
    }

    const winner = targetClaims[0];
    if (!winner.lease_token || winner.attempt_count !== 1) {
      throw new Error("Winning claim did not contain a valid lease token and first attempt");
    }

    pass(
      "Concurrent claim exclusivity",
      `Worker ${winner.worker} claimed the event once; the other worker received no claim`,
    );
    pass("Lease issuance", "Exactly one lease token issued; attempt_count is 1");
  } catch (error) {
    failed = true;
    console.error("\nFAIL  Concurrent outbox test —", error.message);
  } finally {
    // Delete event first because the integration connection is RESTRICTed by its FK.
    if (eventId) {
      try {
        await request(`integration_events?id=eq.${encodeURIComponent(eventId)}`, {
          method: "DELETE",
          headers: { Prefer: "return=minimal" },
        });
        pass("Cleanup event", "Temporary event and its outbox row deleted");
      } catch (error) {
        failed = true;
        console.error("CLEANUP ERROR (event):", error.message);
      }
    }
    if (connectionId) {
      try {
        await request(`integration_connections?id=eq.${encodeURIComponent(connectionId)}`, {
          method: "DELETE",
          headers: { Prefer: "return=minimal" },
        });
        pass("Cleanup integration", "Temporary integration connection deleted");
      } catch (error) {
        failed = true;
        console.error("CLEANUP ERROR (integration):", error.message);
      }
    }
  }

  if (failed) process.exitCode = 1;
  else console.log("\nConcurrent outbox claim test completed successfully.");
}

main().catch((error) => {
  console.error("TEST RUN ABORTED:", error.message);
  process.exitCode = 1;
});
