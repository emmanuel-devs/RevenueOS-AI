import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

const EVENT_TYPE_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const SOURCE_PATTERN = /^[a-z][a-z0-9_]{1,47}$/;
const MAX_PAYLOAD_BYTES = 64 * 1024;

export type ProviderEventInput = {
  provider: string;
  providerAccountId: string;
  eventType: string;
  eventVersion: number;
  sourceSystem: string;
  sourceEventId?: string;
  sourceDedupeKey: string;
  idempotencyKey: string;
  occurredAt?: string;
  correlationId?: string;
  payload: Record<string, unknown>;
};

export type EventAcceptance =
  | { accepted: true; duplicate: boolean; eventId: string; organizationId: string }
  | { accepted: false; code: "invalid_event" | "unknown_integration" | "integration_disabled" | "persistence_failed" };

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validateInput(input: ProviderEventInput): boolean {
  if (!input || typeof input !== "object") return false;
  if (!/^[a-z][a-z0-9_]{1,47}$/.test(input.provider)) return false;
  if (typeof input.providerAccountId !== "string" || input.providerAccountId.trim().length < 1 || input.providerAccountId.length > 255) return false;
  if (!EVENT_TYPE_PATTERN.test(input.eventType)) return false;
  if (!Number.isInteger(input.eventVersion) || input.eventVersion < 1) return false;
  if (!SOURCE_PATTERN.test(input.sourceSystem)) return false;
  if (typeof input.sourceDedupeKey !== "string" || input.sourceDedupeKey.trim().length < 1 || input.sourceDedupeKey.length > 512) return false;
  if (typeof input.idempotencyKey !== "string" || input.idempotencyKey.trim().length < 1 || input.idempotencyKey.length > 512) return false;
  if (!input.payload || typeof input.payload !== "object" || Array.isArray(input.payload)) return false;
  if (Buffer.byteLength(JSON.stringify(input.payload), "utf8") > MAX_PAYLOAD_BYTES) return false;
  if (input.sourceEventId !== undefined && (typeof input.sourceEventId !== "string" || input.sourceEventId.length > 512)) return false;
  if (input.correlationId !== undefined && !isUuid(input.correlationId)) return false;
  if (input.occurredAt !== undefined && Number.isNaN(Date.parse(input.occurredAt))) return false;
  return true;
}

/**
 * Accepts an already-authenticated and provider-normalized event.
 * Tenant identity is derived exclusively from the connected provider account mapping.
 * Callers must verify provider signatures/handshakes before invoking this service.
 */
export async function acceptProviderEvent(input: ProviderEventInput): Promise<EventAcceptance> {
  if (!validateInput(input)) return { accepted: false, code: "invalid_event" };

  // The repository does not yet contain generated Supabase Database types.
  // Keep this compatibility cast scoped to this server-only service until they are generated.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createAdminClient() as SupabaseClient<any>;
  const { data: integration, error: integrationError } = await supabase
    .from("integration_connections")
    .select("id, organization_id, status")
    .eq("provider", input.provider)
    .eq("provider_account_id", input.providerAccountId)
    .maybeSingle();

  if (integrationError || !integration) {
    return { accepted: false, code: "unknown_integration" };
  }
  if (integration.status !== "connected") {
    return { accepted: false, code: "integration_disabled" };
  }

  const eventRow = {
    organization_id: integration.organization_id,
    integration_connection_id: integration.id,
    event_type: input.eventType,
    event_version: input.eventVersion,
    source_system: input.sourceSystem,
    source_event_id: input.sourceEventId ?? null,
    source_dedupe_key: input.sourceDedupeKey,
    idempotency_key: input.idempotencyKey,
    correlation_id: input.correlationId,
    occurred_at: input.occurredAt ? new Date(input.occurredAt).toISOString() : new Date().toISOString(),
    payload: input.payload,
  };

  const { data: inserted, error: insertError } = await supabase
    .from("integration_events")
    .insert(eventRow)
    .select("id, organization_id")
    .single();

  if (!insertError && inserted) {
    return {
      accepted: true,
      duplicate: false,
      eventId: inserted.id,
      organizationId: inserted.organization_id,
    };
  }

  // A uniqueness conflict is treated as an idempotent duplicate only when the
  // same tenant already owns the same source dedupe key or idempotency key.
  const { data: existingBySource } = await supabase
    .from("integration_events")
    .select("id, organization_id")
    .eq("organization_id", integration.organization_id)
    .eq("source_system", input.sourceSystem)
    .eq("source_dedupe_key", input.sourceDedupeKey)
    .maybeSingle();

  const existing = existingBySource ?? (await supabase
    .from("integration_events")
    .select("id, organization_id")
    .eq("organization_id", integration.organization_id)
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle()).data;

  if (existing) {
    return {
      accepted: true,
      duplicate: true,
      eventId: existing.id,
      organizationId: existing.organization_id,
    };
  }

  return { accepted: false, code: "persistence_failed" };
}
