import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { acceptProviderEvent, type ProviderEventInput } from "@/lib/integrations/event-ingress";

const MAX_BODY_BYTES = 3 * 1024 * 1024;
const SOURCE_SYSTEM = "whatsapp";

type WhatsAppMessage = { id: string; timestamp?: string; [key: string]: unknown };
type WhatsAppStatus = { id: string; status: string; timestamp: string; [key: string]: unknown };
type WhatsAppChangeValue = {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  messages?: WhatsAppMessage[];
  statuses?: WhatsAppStatus[];
};
type WhatsAppPayload = {
  object: "whatsapp_business_account";
  entry: Array<{ id?: string; changes: Array<{ field: string; value: WhatsAppChangeValue }> }>;
};

function jsonError(status: number, error: string) {
  return NextResponse.json({ accepted: false, error }, { status });
}

function verifySignature(secret: string, rawBody: Buffer, supplied: string) {
  if (!/^sha256=[a-f0-9]{64}$/i.test(supplied)) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const actual = Buffer.from(supplied.slice(7), "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWhatsAppPayload(value: unknown): value is WhatsAppPayload {
  if (!isRecord(value) || value.object !== "whatsapp_business_account" || !Array.isArray(value.entry)) {
    return false;
  }
  return value.entry.every((entry) =>
    isRecord(entry) && Array.isArray(entry.changes) &&
    entry.changes.every((change) =>
      isRecord(change) && typeof change.field === "string" && isRecord(change.value),
    ),
  );
}

function unixTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{1,12}$/.test(value)) return undefined;
  const date = new Date(Number(value) * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function mapAcceptanceFailure(code: string) {
  if (code === "unknown_integration") return jsonError(404, "unknown_whatsapp_integration");
  if (code === "integration_disabled") return jsonError(403, "whatsapp_integration_not_connected");
  if (code === "invalid_event") return jsonError(400, "invalid_whatsapp_event");
  return jsonError(503, "event_persistence_failed");
}

/** Meta verification handshake. The verify token is distinct from the app secret. */
export async function GET(request: Request) {
  const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!verifyToken || verifyToken.length < 32) {
    return new Response("Webhook verification is not configured.", { status: 503 });
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const suppliedToken = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode !== "subscribe" || suppliedToken !== verifyToken || challenge === null) {
    return new Response("Forbidden", { status: 403 });
  }

  return new Response(challenge, {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * Meta signs the exact request bytes with the Meta App Secret. Each normalized
 * message/status is persisted through the shared tenant-mapped event ingress.
 */
export async function POST(request: Request) {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret || appSecret.length < 32) return jsonError(503, "whatsapp_webhook_not_configured");

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) return jsonError(413, "payload_too_large");

  const rawBody = Buffer.from(await request.arrayBuffer());
  if (rawBody.byteLength > MAX_BODY_BYTES) return jsonError(413, "payload_too_large");

  const signature = request.headers.get("x-hub-signature-256") ?? "";
  if (!verifySignature(appSecret, rawBody, signature)) {
    return jsonError(401, "invalid_meta_signature");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return jsonError(400, "invalid_json");
  }
  if (!isWhatsAppPayload(parsed)) return jsonError(400, "invalid_whatsapp_payload");

  let acceptedCount = 0;
  let duplicateCount = 0;
  let ignoredCount = 0;

  for (const entry of parsed.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") {
        ignoredCount += 1;
        continue;
      }

      const phoneNumberId = change.value.metadata?.phone_number_id;
      if (typeof phoneNumberId !== "string" || phoneNumberId.length < 1 || phoneNumberId.length > 255) {
        return jsonError(400, "missing_phone_number_id");
      }

      const messages = Array.isArray(change.value.messages) ? change.value.messages : [];
      const statuses = Array.isArray(change.value.statuses) ? change.value.statuses : [];

      for (const message of messages) {
        if (!isRecord(message) || typeof message.id !== "string" || message.id.length < 1 || message.id.length > 512) {
          return jsonError(400, "invalid_message_event");
        }
        const occurredAt = unixTimestamp(message.timestamp);
        const input: ProviderEventInput = {
          provider: "whatsapp",
          providerAccountId: phoneNumberId,
          eventType: "whatsapp.message_received",
          eventVersion: 1,
          sourceSystem: SOURCE_SYSTEM,
          sourceEventId: message.id,
          sourceDedupeKey: message.id,
          idempotencyKey: `whatsapp:${phoneNumberId}:message:${message.id}`,
          ...(occurredAt ? { occurredAt } : {}),
          payload: {
            phone_number_id: phoneNumberId,
            display_phone_number: change.value.metadata?.display_phone_number ?? null,
            message,
          },
        };
        const result = await acceptProviderEvent(input);
        if (!result.accepted) return mapAcceptanceFailure(result.code);
        if (result.duplicate) duplicateCount += 1;
        else acceptedCount += 1;
      }

      for (const status of statuses) {
        if (
          !isRecord(status) ||
          typeof status.id !== "string" || status.id.length < 1 || status.id.length > 512 ||
          typeof status.status !== "string" || !/^[a-z_]{1,40}$/.test(status.status) ||
          typeof status.timestamp !== "string"
        ) return jsonError(400, "invalid_message_status_event");

        const occurredAt = unixTimestamp(status.timestamp);
        if (!occurredAt) return jsonError(400, "invalid_message_status_timestamp");
        const dedupeKey = `${status.id}:${status.status}:${status.timestamp}`;
        const input: ProviderEventInput = {
          provider: "whatsapp",
          providerAccountId: phoneNumberId,
          eventType: "whatsapp.message_status_updated",
          eventVersion: 1,
          sourceSystem: SOURCE_SYSTEM,
          sourceEventId: status.id,
          sourceDedupeKey: dedupeKey,
          idempotencyKey: `whatsapp:${phoneNumberId}:status:${dedupeKey}`,
          occurredAt,
          payload: {
            phone_number_id: phoneNumberId,
            display_phone_number: change.value.metadata?.display_phone_number ?? null,
            status,
          },
        };
        const result = await acceptProviderEvent(input);
        if (!result.accepted) return mapAcceptanceFailure(result.code);
        if (result.duplicate) duplicateCount += 1;
        else acceptedCount += 1;
      }
    }
  }

  return NextResponse.json({
    accepted: true,
    accepted_count: acceptedCount,
    duplicate_count: duplicateCount,
    ignored_count: ignoredCount,
  });
}
