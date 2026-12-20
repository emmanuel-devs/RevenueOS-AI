import "server-only";

import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { dispatchOutboxBatch } from "@/lib/integrations/outbox-dispatcher";

const DISPATCH_BATCH_SIZE = 20;

function hasValidDispatchAuthorization(request: Request, secret: string) {
  const authorization = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!authorization.startsWith(prefix)) return false;

  const supplied = Buffer.from(authorization.slice(prefix.length), "utf8");
  const expected = Buffer.from(secret, "utf8");

  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/**
 * Trusted server-to-server trigger for bounded outbox dispatch.
 * Never expose the dispatch secret to browsers or pass it through n8n.
 */
export async function POST(request: Request) {
  const secret = process.env.OUTBOX_DISPATCH_SECRET;
  if (!secret || secret.length < 32) {
    return NextResponse.json(
      { accepted: false, error: "dispatch_endpoint_not_configured" },
      { status: 503 },
    );
  }

  if (!hasValidDispatchAuthorization(request, secret)) {
    return NextResponse.json(
      { accepted: false, error: "unauthorized" },
      { status: 401 },
    );
  }

  try {
    const summary = await dispatchOutboxBatch(DISPATCH_BATCH_SIZE);

    if (summary.configurationError) {
      return NextResponse.json(
        { accepted: false, error: summary.configurationError },
        { status: 503 },
      );
    }

    return NextResponse.json({ accepted: true, ...summary });
  } catch {
    // Do not return database/provider details to the caller.
    return NextResponse.json(
      { accepted: false, error: "dispatch_failed" },
      { status: 503 },
    );
  }
}
