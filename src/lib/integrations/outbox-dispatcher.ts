import "server-only";

import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

const DEFAULT_BATCH_SIZE = 20;
const REQUEST_TIMEOUT_MS = 10_000;

type ClaimedEvent = {
  outbox_id: string;
  lease_token: string;
  organization_id: string;
  event_id: string;
  attempt_count: number;
  event_type: string;
  event_version: number;
  source_system: string;
  source_event_id: string | null;
  idempotency_key: string;
  correlation_id: string;
  occurred_at: string;
  event_payload: Record<string, unknown>;
};

export type DispatchSummary = {
  claimed: number;
  delivered: number;
  retried: number;
  deadLettered: number;
  leaseLost: number;
  configurationError?: "dispatcher_not_configured";
};

function getConfiguration() {
  const endpoint = process.env.N8N_EVENT_WEBHOOK_URL;
  const secret = process.env.N8N_EVENT_WEBHOOK_SECRET;

  if (!endpoint || !secret || secret.length < 32) return null;

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }

  const localHttp = url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !localHttp) return null;
  if (url.username || url.password || url.hash) return null;

  return { endpoint: url.toString(), secret };
}

function signRequest(secret: string, timestamp: string, body: string) {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
}

function safeErrorCode(status: number) {
  return status >= 500 ? "n8n_server_error" : "n8n_rejected_event";
}

/**
 * Dispatches a bounded batch from the durable outbox.
 * Must only be called by a trusted server-side scheduler/worker, never a public route.
 * A 2xx means n8n accepted the webhook, not that downstream work completed.
 */
export async function dispatchOutboxBatch(batchSize = DEFAULT_BATCH_SIZE): Promise<DispatchSummary> {
  const config = getConfiguration();
  if (!config) {
    return {
      claimed: 0,
      delivered: 0,
      retried: 0,
      deadLettered: 0,
      leaseLost: 0,
      configurationError: "dispatcher_not_configured",
    };
  }

  // The repository does not yet contain generated Supabase Database types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createAdminClient() as SupabaseClient<any>;
  const limit = Number.isInteger(batchSize) ? Math.max(1, Math.min(batchSize, 100)) : DEFAULT_BATCH_SIZE;
  const { data, error } = await supabase.rpc("claim_event_outbox", {
    p_limit: limit,
    p_lease_seconds: 300,
  });

  if (error || !Array.isArray(data)) {
    throw new Error("Unable to claim event outbox batch");
  }

  const events = data as ClaimedEvent[];
  const summary: DispatchSummary = {
    claimed: events.length,
    delivered: 0,
    retried: 0,
    deadLettered: 0,
    leaseLost: 0,
  };

  for (const event of events) {
    const envelope = {
      event_id: event.event_id,
      event_type: event.event_type,
      event_version: event.event_version,
      occurred_at: event.occurred_at,
      organization_id: event.organization_id,
      correlation_id: event.correlation_id,
      idempotency_key: event.idempotency_key,
      source: {
        system: event.source_system,
        provider_event_id: event.source_event_id,
      },
      data: event.event_payload,
    };

    const body = JSON.stringify(envelope);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = signRequest(config.secret, timestamp, body);

    let accepted = false;
    let errorCode = "n8n_unavailable";

    try {
      const response = await fetch(config.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-revenueos-timestamp": timestamp,
          "x-revenueos-signature": `sha256=${signature}`,
          "x-revenueos-event-id": event.event_id,
          "idempotency-key": event.idempotency_key,
        },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      accepted = response.ok;
      if (!accepted) errorCode = safeErrorCode(response.status);
    } catch {
      // Network timeout is an unknown outcome. n8n must deduplicate by event_id/idempotency_key.
      errorCode = "n8n_unavailable";
    }

    if (accepted) {
      const { data: completed, error: completeError } = await supabase.rpc("complete_event_outbox", {
        p_outbox_id: event.outbox_id,
        p_lease_token: event.lease_token,
      });

      if (completeError || completed !== true) {
        summary.leaseLost += 1;
        continue;
      }

      // Seed a workflow execution row after n8n accepts the webhook. A fast callback
      // may race this write and create the row first; ignoreDuplicates preserves its
      // more advanced status in that case.
      const { error: executionError } = await supabase.from("workflow_executions").upsert({
        organization_id: event.organization_id,
        event_id: event.event_id,
        workflow_name: "revenueos-event-ingress",
        status: "accepted",
      }, {
        onConflict: "organization_id,event_id",
        ignoreDuplicates: true,
      });

      // Keep the legacy operational run record during migration of dashboard reporting.
      const { error: runError } = await supabase.from("automation_runs").insert({
        organization_id: event.organization_id,
        event_id: event.event_id,
        workflow_name: "revenueos-event-ingress",
        status: "queued",
        attempt_count: event.attempt_count,
      });

      if (executionError || runError) {
        // Delivery is already acknowledged. Do not redeliver solely because telemetry failed.
        // The reconciliation path and event ID remain available for diagnosis.
      }

      summary.delivered += 1;
      continue;
    }

    const { data: failureStatus, error: failureError } = await supabase.rpc("fail_event_outbox", {
      p_outbox_id: event.outbox_id,
      p_lease_token: event.lease_token,
      p_error_code: errorCode,
    });

    if (failureError || failureStatus === "lease_lost") {
      summary.leaseLost += 1;
    } else if (failureStatus === "dead_letter") {
      summary.deadLettered += 1;
    } else {
      summary.retried += 1;
    }
  }

  return summary;
}
