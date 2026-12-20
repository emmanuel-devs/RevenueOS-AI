import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const ALLOWED_ACTIONS = new Set([
  "queued",
  "claimed",
  "retry_scheduled",
  "delivered",
  "dead_lettered",
  "replay_requested",
]);
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 50;
const MAX_OFFSET = 5000;

function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

/**
 * Read-only workspace audit endpoint.
 * Uses the caller's Supabase session so Postgres RLS remains authoritative.
 * The organization ID is always derived from the caller's own membership.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();

  if (claimsError || !claimsData?.claims?.sub) {
    return jsonError(401, "unauthorized");
  }

  const userId = claimsData.claims.sub;
  const { data: memberships, error: membershipError } = await supabase
    .from("memberships")
    .select("organization_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1);

  if (membershipError) return jsonError(503, "workspace_lookup_failed");

  const membership = memberships?.[0];
  if (!membership?.organization_id) return jsonError(403, "workspace_required");

  const role = String(membership.role ?? "").toLowerCase();
  if (role !== "owner" && role !== "admin") {
    return jsonError(403, "insufficient_role");
  }

  const url = new URL(request.url);
  const rawLimit = url.searchParams.get("limit");
  const rawOffset = url.searchParams.get("offset");
  const limit = rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);
  const offset = rawOffset === null ? 0 : Number(rawOffset);
  const action = url.searchParams.get("action");

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_LIMIT ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > MAX_OFFSET
  ) {
    return jsonError(400, "invalid_pagination");
  }

  if (action && !ALLOWED_ACTIONS.has(action)) {
    return jsonError(400, "invalid_action");
  }

  let query = supabase
    .from("event_delivery_audit")
    .select("id, event_id, outbox_id, action, outbox_status, attempt_count, error_code, replay_count, actor_user_id, occurred_at")
    .eq("organization_id", membership.organization_id);

  if (action) query = query.eq("action", action);

  const { data, error } = await query
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit);

  if (error) return jsonError(503, "audit_lookup_failed");

  const rows = data ?? [];
  const records = rows.slice(0, limit);

  return NextResponse.json({
    records,
    pagination: {
      limit,
      offset,
      hasMore: rows.length > limit,
      nextOffset: rows.length > limit ? offset + limit : null,
    },
  });
}
