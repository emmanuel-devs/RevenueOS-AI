import "server-only";

import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_BODY_BYTES = 8 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WORKFLOW_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,159}$/;
const EXECUTION_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,255}$/;
const ERROR_CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

type CallbackBody = {
  event_id: string;
  execution_id: string;
  workflow_name: string;
  status: "running" | "succeeded" | "failed";
  started_at?: string;
  finished_at?: string;
  error_code?: string;
};

function jsonError(status: number, error: string) {
  return NextResponse.json({ accepted: false, error }, { status });
}

function hasValidAuthorization(request: Request, secret: string) {
  const authorization = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!authorization.startsWith(prefix)) return false;
  const supplied = Buffer.from(authorization.slice(prefix.length), "utf8");
  const expected = Buffer.from(secret, "utf8");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isCallbackBody(value: unknown): value is CallbackBody {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  return (
    typeof body.event_id === "string" && UUID_PATTERN.test(body.event_id) &&
    typeof body.execution_id === "string" && EXECUTION_ID_PATTERN.test(body.execution_id) &&
    typeof body.workflow_name === "string" && WORKFLOW_NAME_PATTERN.test(body.workflow_name) &&
    (body.status === "running" || body.status === "succeeded" || body.status === "failed") &&
    (body.started_at === undefined || isTimestamp(body.started_at)) &&
    (body.finished_at === undefined || isTimestamp(body.finished_at)) &&
    (body.error_code === undefined || (typeof body.error_code === "string" && ERROR_CODE_PATTERN.test(body.error_code))) &&
    (body.status === "running" ? body.finished_at === undefined : isTimestamp(body.finished_at))
  );
}

/** Authenticated n8n lifecycle callback. Tenant identity is derived in the database from event_id. */
export async function POST(request: Request) {
  const secret = process.env.N8N_WORKFLOW_CALLBACK_SECRET;
  if (!secret || secret.length < 32) return jsonError(503, "callback_not_configured");
  if (!hasValidAuthorization(request, secret)) return jsonError(401, "unauthorized");

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) return jsonError(413, "payload_too_large");

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return jsonError(413, "payload_too_large");

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return jsonError(400, "invalid_json");
  }
  if (!isCallbackBody(parsed)) return jsonError(400, "invalid_callback");

  // The RPC derives organization_id from the canonical event and protects terminal states.
  // Keep the narrow local cast until Supabase Database types are generated.
  const admin = createAdminClient();
  const callbackRpc = admin.rpc.bind(admin) as unknown as (
    functionName: "record_workflow_execution_callback",
    args: {
      p_event_id: string;
      p_execution_id: string;
      p_workflow_name: string;
      p_status: "running" | "succeeded" | "failed";
      p_started_at: string | null;
      p_finished_at: string | null;
      p_error_code: string | null;
    },
  ) => Promise<{ data: string | null; error: unknown | null }>;

  const { data, error } = await callbackRpc("record_workflow_execution_callback", {
    p_event_id: parsed.event_id,
    p_execution_id: parsed.execution_id,
    p_workflow_name: parsed.workflow_name,
    p_status: parsed.status,
    p_started_at: parsed.started_at ?? null,
    p_finished_at: parsed.finished_at ?? null,
    p_error_code: parsed.error_code ?? null,
  });

  if (error) return jsonError(503, "callback_persistence_failed");
  if (data === "event_not_found") return jsonError(404, "event_not_found");
  if (data === "execution_conflict" || data === "execution_id_conflict" || data === "terminal_state_conflict") {
    return jsonError(409, data);
  }
  if (data !== "recorded" && data !== "duplicate") return jsonError(503, "callback_persistence_failed");

  return NextResponse.json({
    accepted: true,
    duplicate: data === "duplicate",
    event_id: parsed.event_id,
    status: parsed.status,
  });
}
