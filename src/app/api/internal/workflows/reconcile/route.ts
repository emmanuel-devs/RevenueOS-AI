import "server-only";

import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

function hasValidAuthorization(request: Request, secret: string) {
  const authorization = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!authorization.startsWith(prefix)) return false;
  const supplied = Buffer.from(authorization.slice(prefix.length), "utf8");
  const expected = Buffer.from(secret, "utf8");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/** Marks accepted/running executions with no terminal callback as timed out. */
export async function POST(request: Request) {
  const secret = process.env.OUTBOX_DISPATCH_SECRET;
  if (!secret || secret.length < 32) {
    return NextResponse.json({ accepted: false, error: "reconciliation_not_configured" }, { status: 503 });
  }
  if (!hasValidAuthorization(request, secret)) {
    return NextResponse.json({ accepted: false, error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const reconcileRpc = admin.rpc.bind(admin) as unknown as (
    functionName: "reconcile_stale_workflow_executions",
    args: { p_timeout_minutes: number },
  ) => Promise<{ data: number | null; error: unknown | null }>;

  const { data, error } = await reconcileRpc("reconcile_stale_workflow_executions", {
    p_timeout_minutes: 15,
  });

  if (error || typeof data !== "number") {
    return NextResponse.json({ accepted: false, error: "reconciliation_failed" }, { status: 503 });
  }

  return NextResponse.json({ accepted: true, timed_out: data, timeout_minutes: 15 });
}
