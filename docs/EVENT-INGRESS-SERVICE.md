# Event ingress application service

**Status:** First implementation slice committed; provider webhook adapters and dispatch are not implemented.

## Server-only boundary

`src/lib/supabase/admin.ts` creates a Supabase admin client using `SUPABASE_SERVICE_ROLE_KEY`. It imports the `server-only` marker and must only be imported by trusted server modules. The key must remain in the local/deployed server environment; never use a `NEXT_PUBLIC_` name, send it to a browser, include it in an event payload, or store it in n8n credentials.

## Event acceptance

`src/lib/integrations/event-ingress.ts` exports `acceptProviderEvent`. It:

1. Validates provider/account identifiers, dotted event type, positive event version, source system, dedupe/idempotency keys, timestamps, correlation UUID and object payload.
2. Enforces a 64 KiB normalized payload limit.
3. Resolves the provider account against a connected `integration_connections` row.
4. Derives `organization_id` and connection ID from that trusted mapping; caller-supplied tenant IDs are not accepted.
5. Inserts the normalized event. The database trigger atomically creates its pending outbox row.
6. Returns the existing event as an idempotent duplicate when a matching source dedupe key or tenant idempotency key already exists.

The function intentionally does not verify provider signatures. Its caller must first perform provider-specific signature/handshake verification against the exact raw request body, then normalize the verified payload. Do not expose it through a public route until that adapter exists.

## Local configuration

Add `SUPABASE_SERVICE_ROLE_KEY` to the ignored local `.env.local` using the Supabase project's server-side service-role secret. Never paste it into chat or commit it. Restart the Next.js development server after changing environment variables.

## Not yet implemented

- Provider-specific webhook routes and raw-body signature verification.
- Provider verification handshakes and tenant-account mapping lifecycle.
- Automated unit/integration tests for invalid inputs, unknown/disabled accounts, duplicate conflicts and database failures.
- Outbox claim/lease/dispatch worker, authenticated n8n webhook delivery, retry/backoff, dead-letter/replay and audit trail.

This slice is not production-ready webhook ingress or dispatch.
