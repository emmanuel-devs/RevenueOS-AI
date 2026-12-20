# Event ingress and outbox dispatch services

**Status:** Event acceptance, fenced outbox dispatch and hosted outbox verification are complete. A signed internal event-receipt endpoint with timestamp/HMAC verification, canonical database lookup and idempotent inbox persistence is implemented with automated tests. The signed receipt endpoint's 8 unit tests and full local verification (21/21 tests, lint, typecheck and production build) have passed. The local n8n webhook workflow, trusted scheduler, provider-specific webhook adapters and end-to-end local integration test remain outstanding. This is not production-ready ingress.

## Server-only boundary

`src/lib/supabase/admin.ts` creates a Supabase admin client using `SUPABASE_SERVICE_ROLE_KEY`. It imports the `server-only` marker and must only be imported by trusted server modules. The key must remain in the local/deployed server environment; never use a `NEXT_PUBLIC_` name, send it to a browser, include it in an event payload, or store it in n8n credentials.

## Event acceptance

`src/lib/integrations/event-ingress.ts` exports `acceptProviderEvent`. It validates the normalized event, enforces a 64 KiB payload limit, resolves the provider account against a connected `integration_connections` row, derives tenant identity from that trusted mapping, persists the event, and returns an existing event for duplicate source/idempotency keys. The database trigger creates the pending outbox row atomically.

The function intentionally does not verify provider signatures. Its caller must first perform provider-specific signature/handshake verification against the exact raw request body, then normalize the verified payload. Do not expose it through a public route until that adapter exists.

## Outbox lease and delivery lifecycle

Migration `20261220050000_fenced_outbox_delivery.sql` adds a fenced lease token and three service-role-only database functions:

- `claim_event_outbox(limit, lease_seconds)` atomically claims due pending rows and expired processing leases with `FOR UPDATE SKIP LOCKED`, increments the attempt count and returns the event envelope. Batch size is clamped to 1–100; lease duration is clamped to 30–3600 seconds.
- `complete_event_outbox(outbox_id, lease_token)` marks a delivery accepted only when the caller still owns the current lease token.
- `fail_event_outbox(outbox_id, lease_token, error_code)` schedules bounded exponential backoff with jitter, or moves the row to `dead_letter` after five attempts. Error codes are sanitized to a short identifier. A stale worker receives `lease_lost` and cannot settle another worker's claim.

The claim function also moves expired/exhausted rows to dead-letter. These functions are SECURITY DEFINER with an empty search path and execute permission is revoked from public, anon and authenticated roles; only `service_role` can execute them.

## n8n dispatcher

`src/lib/integrations/outbox-dispatcher.ts` exports `dispatchOutboxBatch`. It is a server-only service, not an HTTP route. A trusted scheduler/worker must invoke it; do not expose it directly to unauthenticated requests.

Required server environment:

- `SUPABASE_SERVICE_ROLE_KEY`: privileged Supabase key, server-only.
- `N8N_EVENT_WEBHOOK_URL`: dedicated n8n webhook URL. HTTPS is required except loopback HTTP for local development.
- `N8N_EVENT_WEBHOOK_SECRET`: independent high-entropy secret of at least 32 characters. Never reuse provider credentials or expose this value to a browser.

The dispatcher signs the exact JSON request body with HMAC-SHA256 over `timestamp.body`, sending `x-revenueos-timestamp`, `x-revenueos-signature: sha256=...`, `x-revenueos-event-id` and `idempotency-key`. The receiver boundary is implemented at `POST /api/internal/events/receive`. It verifies the HMAC over the exact raw body with a 5-minute timestamp tolerance, checks the event ID and idempotency headers, reloads the canonical event and tenant from Supabase, and writes a unique `event_inbox` receipt. Duplicate and concurrent deliveries are treated as accepted no-ops. Eight endpoint unit tests cover invalid signatures, stale timestamps, header/envelope mismatch, missing events, first receipt, duplicate receipt and persistence failure; all passed locally as part of the 21/21 test suite. ESLint, TypeScript and the production build also passed. The importable n8n workflow at `n8n/workflows/revenueos-secure-event-receiver.json` captures the incoming raw body as binary and forwards it with the four signed identity headers unchanged. The Next.js receipt endpoint remains the single authoritative HMAC verifier, using constant-time comparison and timestamp tolerance. This avoids duplicating the secret or cryptographic policy in n8n. The workflow is not yet imported or locally integration-tested; do not configure the dispatcher to use it until the local test sequence passes.

A 2xx response means only that n8n accepted the webhook. It does not mean the workflow completed. A timeout is an unknown outcome; the same event may be delivered again, so the receiver must be idempotent. The dispatcher uses a 10-second request timeout, records safe error categories, and does not include secrets or raw provider payloads in diagnostic messages. Accepted delivery is marked delivered using the fenced lease. A queued `automation_runs` record is added as operational metadata; workflow completion tracking is a later callback/integration.

## Trusted outbox dispatch trigger

`POST /api/internal/events/dispatch` is a server-to-server trigger for one bounded batch of up to 20 events. It requires an `Authorization: Bearer <secret>` header, compares the supplied token in constant time, and fails closed when `OUTBOX_DISPATCH_SECRET` is missing or shorter than 32 characters. It returns only a safe batch summary and does not expose database or provider error details. The route is not intended for browsers or direct public use; invoke it only from a trusted scheduler or worker over HTTPS in deployed environments. The dispatch secret is separate from `N8N_EVENT_WEBHOOK_SECRET` and must never be placed in n8n workflow data or client-side code.

The endpoint and its authorization/failure paths have automated tests. A scheduler is not configured yet; do not treat this endpoint as a recurring worker until a trusted scheduler is selected and its authentication, cadence, timeout and overlap behavior are verified.

## Local configuration

Copy the optional dispatcher variables from `.env.example` into the ignored local `.env.local` only when configuring the local receiver. Do not paste secrets into chat or commit them. Restart the Next.js process after environment changes. The local n8n editor is reachable only while the laptop and Docker Desktop are running and is not externally accessible by default.

## Remaining work before production

- Hosted outbox migration, permissions, RLS, lease constraint, 7 transactional lifecycle assertions and simultaneous two-worker claim test are verified.
- Configure and verify a trusted scheduler/worker invocation for the authenticated bounded dispatch endpoint; scheduler cadence, timeout, overlap behavior and operational monitoring remain outstanding.
- Build and test the local n8n webhook workflow: capture raw request body, verify HMAC-SHA256 over `timestamp.body` with constant-time comparison and a 5-minute tolerance, then forward the unchanged body and signature headers to the Next.js receipt endpoint. Keep the shared secret in the n8n server environment, not workflow JSON.
- Implement provider-specific webhook routes, raw-body signature verification, handshakes and integration-account lifecycle.
- Add durable dispatch audit/alerts, dead-letter inspection and authorized replay.
- Add authenticated workflow completion callbacks and reconciliation for ambiguous delivery outcomes.
- Add automated tests for provider signature, tenant authorization, retry races and real local n8n acceptance.

Do not send real provider webhooks or production events to this incomplete path.
