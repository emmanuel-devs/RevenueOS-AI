# Integration event foundation — database schema

**Migrations:** `20261220020000_integration_event_foundation.sql`, `20261220032000_fix_event_type_validation.sql`, `20261220050000_fenced_outbox_delivery.sql`
**Status:** Complete — both migrations are applied and synchronized with hosted Supabase. SQL validation, outbox, deduplication and idempotency checks passed. Runtime authenticated tenant-isolation tests passed 20/20 checks across all five tables using two temporary owner accounts. Each account could read its own organization's records and received zero rows for the other organization's records. Temporary test organizations and Auth users were deleted.

## Tables

| Table | Purpose |
|---|---|
| `integration_connections` | Tenant-owned provider account mapping and non-secret connection metadata |
| `integration_events` | Normalized, versioned event envelope, source deduplication key and correlation ID |
| `event_outbox` | Durable dispatch queue; an AFTER INSERT trigger creates its row in the same transaction as the event |
| `event_inbox` | Per-consumer receipt and idempotency ledger |
| `automation_runs` | n8n execution reference and safe operational status |

## Security model

- Every table has `organization_id` and RLS enabled.
- Authenticated owner/admin roles can read operational metadata for their own organization only. Runtime tests verified owner isolation for all five tables in both directions (20/20 checks).
- Authenticated browser roles have no insert, update or delete grants on these tables.
- Trusted server-side service operations use the Supabase service role only inside protected server environments. It must never be exposed to a browser or placed in n8n workflow payloads.
- Composite foreign keys prevent an event, connection, inbox receipt, outbox row or automation run from associating records across organizations.
- The outbox trigger atomically inserts a pending outbox record when an event is inserted.

## Event type validation

Event types use lowercase dotted names such as `sales.order.created`. The follow-up migration corrects the PostgreSQL regular expression so the separator dot is matched literally. Hosted SQL validation confirmed that `sales.order.created` is accepted while `sales..created` and `Sales.order.created` are rejected. A database insert test also confirmed malformed event types are rejected by the constraint.

## Idempotency constraints

- Provider/source deduplication: unique `(organization_id, source_system, source_dedupe_key)`, so provider event identifiers may safely repeat across tenants.
- Tenant event idempotency: unique `(organization_id, idempotency_key)`.
- One outbox row per event. A functional database test inserted a valid event and confirmed exactly one pending outbox row was created automatically; deleting the event removed its outbox row through the foreign-key cascade.
- Functional duplicate tests confirmed that repeated `(organization_id, source_system, source_dedupe_key)` and `(organization_id, idempotency_key)` values are rejected. The test event was removed and cleanup verified zero remaining test events.
- Inbox receipts are unique by `(organization_id, consumer_name, event_id)` and `(organization_id, consumer_name, idempotency_key)`.
- n8n execution IDs are unique when supplied.


## Outbox lease lifecycle

The fenced delivery migration adds `lock_token` and service-role-only functions for atomic batch claiming, completion and failure settlement. Claims use `FOR UPDATE SKIP LOCKED`, reclaim expired leases, clamp batch/lease bounds, and increment attempts. Completion/failure require the exact lease token, preventing an expired worker from settling a newer worker's claim. Failures use bounded exponential backoff with jitter and move exhausted rows to `dead_letter` after five attempts. These database functions have not yet been applied/verified in the hosted project; run the migration and concurrency/failure SQL checks before relying on them.

The application dispatcher signs exact webhook bodies with HMAC-SHA256 and uses a separate server-only n8n secret. The n8n-side verifier and worker scheduler are not implemented; a successful HTTP 2xx means accepted by the receiver only, not completed by the workflow.

## Important implementation limits

This migration is a storage foundation, not a working event dispatcher. It does not yet implement provider signature verification, webhook routes, tenant resolution from provider account IDs, a polling/claim worker, bounded retry scheduling, dead-letter alerting, replay authorization, or narrow application callback endpoints. Do not send real provider webhooks to it yet.

Before production, add a least-privilege server-side event service (or narrowly scoped database functions), transactional state-change + outbox emission, safe outbox claiming/locking, bounded retry/backoff, stale-lock recovery, replay controls and automated tests. Runtime authenticated cross-tenant policy tests for these five tables passed 20/20 checks. The tests used two temporary owner accounts and separate organizations, verified own-tenant reads and cross-tenant denial for every table, then removed the temporary organizations and Auth users. Never hand n8n a Supabase service-role key.
