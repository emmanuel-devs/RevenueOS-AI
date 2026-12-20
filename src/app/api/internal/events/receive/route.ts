import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 300;
const CONSUMER_NAME = "revenueos-n8n-event-receiver";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EVENT_TYPE_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

type EventEnvelope = {
  event_id: string;
  event_type: string;
  event_version: number;
  occurred_at: string;
  organization_id: string;
  correlation_id: string;
  idempotency_key: string;
  source: {
    system: string;
    provider_event_id: string | null;
  };
  data: Record<string, unknown>;
};

type StoredEvent = {
  id: string;
  organization_id: string;
  idempotency_key: string;
  event_type: string;
  event_version: number;
  source_system: string;
  source_event_id: string | null;
  correlation_id: string;
};

function jsonError(status: number, code: string) {
  return NextResponse.json({ accepted: false, error: code }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEnvelope(value: unknown): value is EventEnvelope {
  if (!isRecord(value) || !isRecord(value.source) || !isRecord(value.data)) return false;

  return (
    typeof value.event_id === "string" &&
    UUID_PATTERN.test(value.event_id) &&
    typeof value.event_type === "string" &&
    EVENT_TYPE_PATTERN.test(value.event_type) &&
    Number.isInteger(value.event_version) &&
    Number(value.event_version) > 0 &&
    typeof value.occurred_at === "string" &&
    Number.isFinite(Date.parse(value.occurred_at)) &&
    typeof value.organization_id === "string" &&
    UUID_PATTERN.test(value.organization_id) &&
    typeof value.correlation_id === "string" &&
    UUID_PATTERN.test(value.correlation_id) &&
    typeof value.idempotency_key === "string" &&
    value.idempotency_key.trim().length > 0 &&
    value.idempotency_key.length <= 512 &&
    typeof value.source.system === "string" &&
    /^[a-z][a-z0-9_]{1,47}$/.test(value.source.system) &&
    (value.source.provider_event_id === null ||
      typeof value.source.provider_event_id === "string") &&
    (value.source.provider_event_id === null ||
      value.source.provider_event_id.length <= 512)
  );
}

function verifySignature(secret: string, timestamp: string, body: string, supplied: string) {
  if (!/^\d{10}$/.test(timestamp) || !/^sha256=[a-f0-9]{64}$/i.test(supplied)) return false;

  const timestampSeconds = Number(timestamp);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > MAX_CLOCK_SKEW_SECONDS) return false;

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest();
  const actual = Buffer.from(supplied.slice("sha256=".length), "hex");

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Authenticated n8n acknowledgement endpoint.
 * It verifies the original dispatcher signature over the exact raw body,
 * re-loads the canonical event from Supabase, then durably records receipt.
 * The n8n service never receives the Supabase service-role key.
 */
export async function POST(request: Request) {
  const secret = process.env.N8N_EVENT_WEBHOOK_SECRET;
  if (!secret || secret.length < 32) return jsonError(503, "receiver_not_configured");

  const timestamp = request.headers.get("x-revenueos-timestamp") ?? "";
  const signature = request.headers.get("x-revenueos-signature") ?? "";
  const headerEventId = request.headers.get("x-revenueos-event-id") ?? "";
  const headerIdempotencyKey = request.headers.get("idempotency-key") ?? "";

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) return jsonError(413, "payload_too_large");

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonError(413, "payload_too_large");
  }

  if (!verifySignature(secret, timestamp, rawBody, signature)) {
    return jsonError(401, "invalid_or_expired_signature");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return jsonError(400, "invalid_json");
  }

  if (!isEnvelope(parsed)) return jsonError(400, "invalid_event_envelope");
  if (
    headerEventId !== parsed.event_id ||
    headerIdempotencyKey !== parsed.idempotency_key
  ) {
    return jsonError(400, "event_header_mismatch");
  }

  // The body is authenticated, but the database remains the source of truth.
  // Derive tenant and idempotency values from the stored event, not from n8n.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createAdminClient() as SupabaseClient<any>;
  const { data: event, error: eventError } = await supabase
    .from("integration_events")
    .select(
      "id, organization_id, idempotency_key, event_type, event_version, source_system, source_event_id, correlation_id",
    )
    .eq("id", parsed.event_id)
    .maybeSingle();

  if (eventError) return jsonError(503, "event_lookup_failed");
  if (!event) return jsonError(404, "event_not_found");

  const storedEvent = event as StoredEvent;
  if (
    storedEvent.organization_id !== parsed.organization_id ||
    storedEvent.idempotency_key !== parsed.idempotency_key ||
    storedEvent.event_type !== parsed.event_type ||
    storedEvent.event_version !== parsed.event_version ||
    storedEvent.source_system !== parsed.source.system ||
    storedEvent.source_event_id !== parsed.source.provider_event_id ||
    storedEvent.correlation_id !== parsed.correlation_id
  ) {
    return jsonError(409, "event_envelope_mismatch");
  }

  const { data: existing, error: existingError } = await supabase
    .from("event_inbox")
    .select("id")
    .eq("organization_id", storedEvent.organization_id)
    .eq("consumer_name", CONSUMER_NAME)
    .eq("event_id", storedEvent.id)
    .maybeSingle();

  if (existingError) return jsonError(503, "inbox_lookup_failed");
  if (existing) {
    return NextResponse.json({
      accepted: true,
      duplicate: true,
      event_id: storedEvent.id,
      status: "already_received",
    });
  }

  const { data: inserted, error: insertError } = await supabase
    .from("event_inbox")
    .upsert(
      {
        organization_id: storedEvent.organization_id,
        event_id: storedEvent.id,
        consumer_name: CONSUMER_NAME,
        idempotency_key: storedEvent.idempotency_key,
        status: "received",
      },
      {
        onConflict: "organization_id,consumer_name,event_id",
        ignoreDuplicates: true,
      },
    )
    .select("id");

  if (insertError) return jsonError(503, "inbox_persistence_failed");

  // A concurrent delivery may win the unique insert after the lookup above.
  // An empty representation means the conflict was safely ignored.
  if (!inserted?.length) {
    return NextResponse.json({
      accepted: true,
      duplicate: true,
      event_id: storedEvent.id,
      status: "already_received",
    });
  }

  return NextResponse.json(
    {
      accepted: true,
      duplicate: false,
      event_id: storedEvent.id,
      status: "received",
    },
    { status: 202 },
  );
}
