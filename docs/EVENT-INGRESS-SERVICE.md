# Event ingress and outbox dispatch services

**Status:** Normalized event acceptance, fenced outbox lifecycle, signed internal receipt, authenticated bounded dispatch, local n8n receiver workflow, Meta WhatsApp webhook adapter and tenant-scoped read-only audit API/UI are implemented. The local suite passed 42/42 tests; lint, typecheck and production build passed. Live local dispatch, retry and idempotent receipt were verified. The hosted immutable audit migration and append-only protections are verified. Audit visibility checks passed: the workspace owner loaded the audit page; a simulated ordinary `operator` had no audit role and saw zero audit records; a simulated authenticated user with no Bricks & Frame membership saw zero workspace memberships and zero audit records. These RLS tests ran in rollback-only transactions. Authorized dead-letter inspection/replay is implemented and live-verified. Workflow completion callback and reconciliation code plus migration are now added but remain unverified until the migration is applied and local tests/integration checks pass. Additional provider adapters and production-like failure tests remain outstanding. No real Meta app or phone-number integration has been configured, and no production scheduler is active. This is not production-ready ingress.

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

The dispatcher signs the exact JSON request body with HMAC-SHA256 over `timestamp.body`, sending `x-revenueos-timestamp`, `x-revenueos-signature: sha256=...`, `x-revenueos-event-id` and `idempotency-key`. The receiver boundary is implemented at `POST /api/internal/events/receive`. It verifies the HMAC over the exact raw body with a 5-minute timestamp tolerance, checks the event ID and idempotency headers, reloads the canonical event and tenant from Supabase, and writes a unique `event_inbox` receipt. Duplicate and concurrent deliveries are treated as accepted no-ops. Eight endpoint unit tests cover invalid signatures, stale timestamps, header/envelope mismatch, missing events, first receipt, duplicate receipt and persistence failure; all passed locally as part of the 21/21 test suite. ESLint, TypeScript and the production build also passed. The n8n workflow at `n8n/workflows/revenueos-secure-event-receiver.json` was imported locally and its three nodes were verified connected. It captures the incoming raw body as binary and forwards it with the four signed identity headers unchanged. The Next.js receipt endpoint remains the single authoritative HMAC verifier, using constant-time comparison and timestamp tolerance. This avoids duplicating the secret or cryptographic policy in n8n. A live dispatch through the authenticated app endpoint to the n8n test webhook returned HTTP 200 with `claimed: 1`, `delivered: 1`; the receipt endpoint persisted the inbox record with status `received`. A duplicate receipt test had previously confirmed idempotency. The n8n test webhook requires the workflow to be actively listening; the local `/webhook-test/` URL is temporary and is not suitable for unattended recurring dispatch.

A 2xx response means only that n8n accepted the webhook. It does not mean the workflow completed. A timeout is an unknown outcome; the same event may be delivered again, so the receiver must be idempotent. The dispatcher uses a 10-second request timeout, records safe error categories, and does not include secrets or raw provider payloads in diagnostic messages. Accepted delivery is marked delivered using the fenced lease. A `workflow_executions` row is seeded as `accepted` after n8n accepts the webhook; a fast callback may create it first, and the dispatch upsert preserves that callback's advanced state. The legacy `automation_runs` row remains as transitional operational metadata. Workflow terminal state is recorded only through the authenticated callback, never inferred from webhook receipt.

## Trusted outbox dispatch trigger

`POST /api/internal/events/dispatch` is a server-to-server trigger for one bounded batch of up to 20 events. It requires an `Authorization: Bearer <secret>` header, compares the supplied token in constant time, and fails closed when `OUTBOX_DISPATCH_SECRET` is missing or shorter than 32 characters. It returns only a safe batch summary and does not expose database or provider error details. The route is not intended for browsers or direct public use; invoke it only from a trusted scheduler or worker over HTTPS in deployed environments. The dispatch secret is separate from `N8N_EVENT_WEBHOOK_SECRET` and must never be placed in n8n workflow data or client-side code.

The endpoint and its authorization/failure paths have automated tests. Its local authenticated invocation was verified: an initial request with no active n8n test listener produced a retryable failure; after activating the listener, the next invocation delivered the event and the receiver persisted it. A scheduler is not configured yet. The current proposed option is Supabase Cron (`pg_cron`) plus `pg_net`, invoking this HTTPS endpoint with a bearer secret stored in Supabase Vault. This remains a proposal until the Next.js production URL is available, the required Supabase extensions/Vault entries are configured, and a live scheduled invocation is verified. Start with a one-minute cadence; the outbox's `SKIP LOCKED` claims and fenced lease tokens protect concurrent claims, but monitor both Cron run history and pg_net HTTP responses. Never point the scheduler at localhost or the temporary n8n `/webhook-test/` URL. Local development continues to use manual authenticated invocation.

## Local configuration

Copy the optional dispatcher variables from `.env.example` into the ignored local `.env.local` only when configuring the local receiver. Do not paste secrets into chat or commit them. Restart the Next.js process after environment changes. The local n8n editor is reachable only while the laptop and Docker Desktop are running and is not externally accessible by default.


## Workflow completion callback and reconciliation

Migration `20261223050000_workflow_completion_reconciliation.sql` adds tenant-scoped `workflow_executions`, unique per organization/event for the initial single-workflow receiver. Its lifecycle is `accepted` → `running` → `succeeded` or `failed`; reconciliation can move stale `accepted`/`running` rows to `timed_out`. Terminal states cannot be overwritten by late callbacks.

The dispatcher seeds an `accepted` row only after n8n returns a successful webhook response. The callback may race that write; the dispatch upsert uses `ignoreDuplicates`, so an already-recorded callback state is not overwritten.

`POST /api/internal/workflows/callback` requires `Authorization: Bearer <N8N_WORKFLOW_CALLBACK_SECRET>`. It accepts only event ID, n8n execution ID, workflow name, lifecycle status, timestamps and a sanitized error code. It accepts no organization ID. The database RPC derives the organization from the canonical event, enforces one execution identity per event, records callbacks idempotently and prevents terminal-state regression. Configure the same independently generated secret in the n8n Header Auth credential store; do not hardcode it in workflow JSON or pass it in URLs/payloads.

`POST /api/internal/workflows/reconcile` requires the existing trusted `OUTBOX_DISPATCH_SECRET` and marks accepted/running executions older than the bounded 15-minute threshold as timed out. This endpoint is intended for a trusted scheduler/worker only. No scheduler is configured locally; invoke it manually for tests. The reconciliation function is service-role-only.

The existing imported n8n receiver workflow has not yet been modified to call the callback endpoint. That wiring requires configuring the n8n Header Auth credential and explicit success/error callback branches. Until those branches are added and tested, the callback endpoint and reconciliation are implementation-ready but not an end-to-end completed workflow integration. Do not report a workflow as succeeded merely because the receiver acknowledged it.

## WhatsApp Cloud API webhook adapter

`src/app/api/webhooks/whatsapp/route.ts` implements the Meta WhatsApp Cloud API webhook boundary. `GET` handles the `hub.mode=subscribe` verification handshake using the separate `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. `POST` verifies `X-Hub-Signature-256` as HMAC-SHA256 over the exact raw request bytes using `META_APP_SECRET`, enforces a 3 MiB body limit, validates the WhatsApp Business Account payload shape, and normalizes inbound messages and outbound message statuses. The phone number ID from webhook metadata is used only as a lookup key; `acceptProviderEvent` derives the organization from the trusted connected integration record. Message IDs and status tuples form stable deduplication/idempotency keys. Persistence failures return 503 so Meta can retry; duplicates are acknowledged as safe no-ops. Unsupported subscription fields are ignored rather than treated as business events.

Required local server environment variables are listed in `.env.example`: `META_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Keep both server-side and separate from the n8n dispatcher secrets. The route is implemented but not yet configured with a real Meta app, phone-number integration record, public HTTPS callback or verified provider test. Automated route tests cover handshake success/failure, invalid signature, message/status normalization, duplicate handling, malformed payloads, persistence failure and unsupported fields.

## Remaining work before production

- Hosted outbox migration, permissions, RLS, lease constraint, 7 transactional lifecycle assertions and simultaneous two-worker claim test are verified.
- Configure and verify the proposed Supabase Cron + pg_net invocation after the Next.js app has a stable HTTPS production URL. Store URL and dispatch bearer secret in Supabase Vault; verify cadence, timeout, overlap behavior, Cron run history and pg_net HTTP response monitoring.
- Select and configure a trusted recurring scheduler for the authenticated dispatch endpoint, then verify cadence, timeout, overlap behavior and failure monitoring. The local n8n test webhook is only a temporary listener; use an always-on active webhook in deployed environments.
- Implement provider-specific webhook routes, raw-body signature verification, handshakes and integration-account lifecycle.
- Tenant-scoped read-only audit API/UI is implemented and verified for owner access, ordinary operator denial and cross-tenant isolation. Add durable dispatch alerts; implement dead-letter inspection and authorized replay through the fenced outbox lifecycle.
- Wire the imported n8n workflow to send authenticated running/succeeded/failed callbacks using an n8n Header Auth credential; verify both success and error branches.
- Apply and verify the workflow execution migration, callback idempotency/terminal-state protection, stale-run reconciliation and tenant-scoped execution visibility.
- Add automated tests for provider signatures, tenant authorization, retry races, workflow completion callbacks and production-like n8n acceptance.

Do not send real provider webhooks or production events to this incomplete path.


## Immutable outbox delivery audit

Migration `20261220140000_event_delivery_audit.sql` adds tenant-scoped `event_delivery_audit` records. A database trigger writes an audit row in the same transaction whenever an outbox row is queued, claimed (including expired-lease reclaim), scheduled for retry, delivered or moved to dead-letter. Each record captures the organization, event/outbox IDs, resulting status, attempt count, safe error code and timestamp; it deliberately excludes raw payloads, provider responses and secrets.

Authenticated workspace owners/admins have read-only access subject to organization RLS. Writes are performed by the database trigger under its constrained SECURITY DEFINER function; the trigger function is not executable by client roles. Applied to hosted Supabase. Verified owner/admin read policy and RLS, authenticated/service_role SELECT-only grants, postgres-owned SECURITY DEFINER audit writer, non-SECURITY DEFINER mutation guard, BEFORE UPDATE/DELETE and BEFORE TRUNCATE rejection triggers, and RESTRICT foreign keys preserving audit evidence. A rollback-only lifecycle test exercised queued, claimed, retry-scheduled and delivered records; all mutation attempts were rejected and cleanup verification returned zero test events, audit records and outbox records. Tenant-scoped read-only audit API/UI is implemented and verified. The API derives the organization from the authenticated user's membership, permits only owner/admin roles, and queries the audit table with a server-derived organization filter while database RLS provides a second boundary. The owner successfully loaded the UI. Rollback-only RLS tests confirmed that an ordinary `operator` receives no audit rows and that an authenticated user with no membership in Bricks & Frame sees neither workspace memberships nor audit rows. The local test/lint/typecheck/build suite passed (42/42 tests). Next implement authorized dead-letter inspection and replay. Replay must use the fenced lease/claim lifecycle; never manually reset outbox rows or bypass fenced lease functions.
