import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_RECORDS = 50;

function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

async function getAuthorizedWorkspace() {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  if (claimsError || !claimsData?.claims?.sub) {
    return { ok: false as const, response: jsonError(401, "unauthorized") };
  }

  const userId = claimsData.claims.sub;
  const { data: memberships, error: membershipError } = await supabase
    .from("memberships")
    .select("organization_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1);

  if (membershipError) return { ok: false as const, response: jsonError(503, "workspace_lookup_failed") };
  const membership = memberships?.[0];
  if (!membership?.organization_id) {
    return { ok: false as const, response: jsonError(403, "workspace_required") };
  }

  const role = String(membership.role ?? "").toLowerCase();
  if (role !== "owner" && role !== "admin") {
    return { ok: false as const, response: jsonError(403, "insufficient_role") };
  }

  return { ok: true as const, supabase, userId, organizationId: membership.organization_id };
}

/** Lists safe dead-letter metadata for the caller's own workspace only. */
export async function GET(): Promise<NextResponse> {
  const access = await getAuthorizedWorkspace();
  if (!access.ok) return access.response;

  const { data: outboxRows, error: outboxError } = await access.supabase
    .from("event_outbox")
    .select("id, event_id, attempt_count, last_error_code, replay_count, created_at, updated_at")
    .eq("organization_id", access.organizationId)
    .eq("status", "dead_letter")
    .order("updated_at", { ascending: false })
    .limit(MAX_RECORDS);

  if (outboxError) return jsonError(503, "dead_letter_lookup_failed");
  const rows = outboxRows ?? [];
  if (rows.length === 0) return NextResponse.json({ records: [] });

  const eventIds = rows.map((row) => row.event_id);
  const { data: events, error: eventError } = await access.supabase
    .from("integration_events")
    .select("id, event_type, source_system, occurred_at")
    .eq("organization_id", access.organizationId)
    .in("id", eventIds);

  if (eventError) return jsonError(503, "event_metadata_lookup_failed");
  const eventById = new Map((events ?? []).map((event) => [event.id, event]));

  return NextResponse.json({
    records: rows.map((row) => ({
      outbox_id: row.id,
      event_id: row.event_id,
      attempt_count: row.attempt_count,
      last_error_code: row.last_error_code,
      replay_count: row.replay_count,
      created_at: row.created_at,
      updated_at: row.updated_at,
      event: eventById.get(row.event_id) ?? null,
    })),
  });
}

/** Requeues one dead-letter event through a service-role-only atomic RPC. */
export async function POST(request: Request): Promise<NextResponse> {
  const access = await getAuthorizedWorkspace();
  if (!access.ok) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid_request");
  }

  if (
    !body ||
    typeof body !== "object" ||
    !("outboxId" in body) ||
    typeof body.outboxId !== "string" ||
    !UUID_PATTERN.test(body.outboxId)
  ) {
    return jsonError(400, "invalid_outbox_id");
  }

  const admin = createAdminClient();
  // The generated Supabase client schema does not yet include this migration RPC.
  // Keep the narrow signature local rather than weakening the client globally.
  const replayRpc = admin.rpc.bind(admin) as unknown as (
    functionName: "replay_dead_letter_event",
    args: {
      p_organization_id: string;
      p_outbox_id: string;
      p_actor_user_id: string;
    },
  ) => Promise<{ data: boolean | null; error: unknown | null }>;
  const { data, error } = await replayRpc("replay_dead_letter_event", {
    p_organization_id: access.organizationId,
    p_outbox_id: body.outboxId,
    p_actor_user_id: access.userId,
  });

  if (error) return jsonError(503, "replay_unavailable");
  if (data !== true) return jsonError(409, "dead_letter_not_replayable");

  return NextResponse.json({ accepted: true, outboxId: body.outboxId });
}
