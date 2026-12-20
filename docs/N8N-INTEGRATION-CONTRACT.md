# RevenueOS AI — n8n Integration Contract

**Status:** Architecture contract; implementation is not yet deployed.
**Version:** 1
**Last updated:** 2026-12-20

This document defines how the Next.js application, Supabase and n8n exchange work. It is a design contract, not evidence that provider webhooks, an outbox, or production endpoints already exist.

## 1. Authority and responsibilities

| Component | Owns | Must not own |
|---|---|---|
| Next.js server/application services | User authentication, membership and role authorization, business rules, validation, provider webhook verification, approval gates, durable event creation | Long-running cross-provider orchestration |
| Supabase/PostgreSQL | System-of-record data, tenant-scoped persistence, constraints, RLS, event/outbox/idempotency records and audit history | Workflow orchestration or provider credentials exposed to clients |
| n8n | Scheduling, orchestration, provider/API coordination, bounded retries, operational workflow status and human notification | Tenant authorization, authoritative order/payment state, price/stock decisions, campaign approval or sole copy of business data |
| External providers | Provider-side delivery and transaction facts | Direct authority over RevenueOS tenant identity or internal business permissions |

The browser never calls n8n directly for privileged operations. User-initiated actions go through authenticated Next.js server routes/actions, which derive the user and organization from the verified session and membership.

## 2. Communication paths

### A. External provider to RevenueOS

Provider webhooks terminate at application-owned HTTPS endpoints, not directly at an n8n workflow for critical business events.

Proposed route families (not implemented yet):

- `POST /api/webhooks/meta`
- `GET|POST /api/webhooks/whatsapp` (provider verification and event delivery)
- `POST /api/webhooks/payments/{provider}`

Ingress requirements:

1. Enforce HTTPS in deployed environments and a request body size limit.
2. For signed providers, verify the provider signature against the exact raw request body before parsing or trusting the payload. Use the provider's documented signature algorithm and constant-time comparison where applicable.
3. Handle provider verification handshakes separately from event delivery; validate challenge/token values and do not treat a handshake as a business event.
4. Validate the payload against a versioned provider adapter schema. Reject malformed or unsupported events safely.
5. Resolve the tenant by looking up a previously connected provider account/integration identifier in server-controlled records. Never accept `organization_id` supplied by an external payload as proof of tenant ownership.
6. Persist a normalized event and its deduplication key before acknowledging delivery. Return a quick 2xx only after durable acceptance; return an appropriate retryable failure when persistence fails.
7. Do not perform slow AI generation or multi-step orchestration inside the webhook request.

Provider-specific signature verification belongs in the relevant adapter. Payment events must additionally be checked against provider transaction details where appropriate; screenshots, chat claims and unsigned callbacks never verify payment.

### B. Next.js application to n8n

The application dispatches only validated, durable events to named n8n webhook workflows.

- Use a dedicated internal webhook credential, separate from all provider credentials and user credentials.
- For local development, keep n8n bound to `127.0.0.1:5678`; do not expose it publicly.
- For deployed environments, require HTTPS and a high-entropy, independently generated service credential. Store it only in server-side environment/secret storage and n8n Credentials. Never put it in browser variables, workflow payloads, Git, execution logs or URLs.
- Include an event timestamp, event ID and idempotency key. Reject stale/replayed deliveries at the trusted ingress/dispatch boundary. A stronger HMAC signature over timestamp plus exact body should be used when the dispatcher and verifier are implemented and tested; do not invent a signature format independently of its shared test vectors.
- Use a separate credential per environment and rotate it deliberately. Restrict n8n webhook paths and workflow activation to the intended event types.
- Treat every webhook body as untrusted input even after transport authentication: validate schema, allowed event type, payload size and referenced record ownership before acting.

A successful webhook response means “accepted for processing”, not “the business operation completed”.

### C. n8n back to application services

n8n must call narrowly scoped Next.js internal API endpoints for operations that change business state. Each endpoint must:

- Authenticate the n8n service identity using a separate server-side credential.
- Accept an explicit operation and resource reference, not arbitrary SQL or a caller-selected organization context.
- Re-load the referenced record and derive its organization from trusted database relationships.
- Enforce the required business rules and approval state in the application/database.
- Use an idempotency key for state-changing operations.
- Write an audit event and return a structured result.

n8n must not receive or use the Supabase service-role key as a shortcut to bypass RLS. It must not connect to production tables with broad write privileges. Direct provider calls from n8n may be used for orchestration only when the relevant credentials are stored in n8n's credential store and the final business-state change is confirmed through an authorized application service.

## 3. Canonical internal event envelope

Version 1 event envelope:

```json
{
  "event_id": "UUID",
  "event_type": "lead.received",
  "event_version": 1,
  "occurred_at": "2026-12-20T12:00:00.000Z",
  "organization_id": "UUID",
  "correlation_id": "UUID",
  "idempotency_key": "provider:account-id:provider-event-id",
  "source": {
    "system": "whatsapp",
    "provider_event_id": "provider-defined-id"
  },
  "data": {}
}
```

Contract rules:

- `event_id` is generated by RevenueOS and immutable.
- `event_type` is a namespaced, allowlisted string such as `lead.received`, `message.received`, `payment.succeeded` or `campaign.approval_requested`.
- `event_version` is an integer. Breaking changes require a new version or an explicit migration plan.
- All timestamps are ISO-8601 UTC.
- `organization_id` is populated only after trusted server-side tenant resolution. It is context, not an authorization credential.
- `correlation_id` links related operations across API requests, events and workflow runs.
- `idempotency_key` is stable across provider retries for the same logical event.
- `data` contains the minimum necessary normalized payload; do not include secrets, access tokens, full payment card data or unnecessary personal data.
- Unknown event types and unsupported versions are rejected or quarantined, never guessed.

Example response from a dispatch/acceptance endpoint:

```json
{
  "accepted": true,
  "event_id": "UUID",
  "status": "queued"
}
```

This response does not mean the workflow or downstream business action has completed.

## 4. Durable delivery, idempotency and retries

Implement a transactional outbox/inbox pattern before relying on asynchronous business events. The exact schema is a later migration; this document does not create these tables.

Proposed records:

- `integration_events`: normalized accepted event, tenant, type/version, source, correlation ID and safe payload.
- `event_outbox`: event ID, delivery status, attempt count, next attempt time, last safe error and delivered timestamp.
- `event_inbox` (or equivalent unique processing ledger): consumer/workflow name, event ID, idempotency key, processing status and completion timestamp.
- `automation_runs`: event ID, n8n execution reference, workflow/version, status and safe diagnostic metadata.
- `audit_logs`: actor/service, tenant, action, target, outcome and correlation ID for sensitive state changes.

Required constraints and behavior:

1. Unique provider delivery key per provider/account/event, or a documented deterministic fallback when a provider has no event ID.
2. Unique consumer + event ID (or consumer + idempotency key) so retries cannot repeat the same logical effect.
3. Persist the business event and outbox record in the same database transaction as the state change that emits it.
4. Dispatch pending outbox rows with bounded exponential backoff and jitter; cap attempts and move exhausted deliveries to a visible dead-letter state.
5. n8n records receipt before performing work and returns/records duplicate receipt as a no-op.
6. Every downstream write (order creation, payment transition, message send, campaign action) has its own idempotency protection. Workflow-level dedupe alone is insufficient.
7. A timeout is an unknown outcome, not proof of failure. Query the operation's durable status before retrying a non-idempotent provider action.
8. Provide an operator-visible replay path that reuses the original event/idempotency key and records who initiated replay.

Suggested initial retry policy: exponential backoff with jitter, maximum 5 delivery attempts, then dead-letter + alert. Tune per provider limits and event criticality before production; payment verification and outbound messaging may need different policies.

## 5. Workflow contract

Every workflow must have a short, versioned specification containing:

- Stable workflow ID/name and owner.
- Trigger event types and supported event versions.
- Required input schema and example fixture.
- Output/acknowledgement semantics.
- Authentication credential name (never the secret).
- Tenant/resource revalidation steps.
- Idempotency key and duplicate behavior.
- Timeout, retry, rate-limit and dead-letter behavior.
- Human approval or escalation conditions.
- Safe logging fields and alert destination.
- Test cases for valid, invalid, duplicate, unauthorized, timeout and provider-failure scenarios.

Use small workflows with explicit success/error branches. A workflow execution ID is diagnostic metadata, not the canonical business record.

## 6. Tenant isolation and authorization

- The authenticated Next.js session determines the user ID. Membership lookup determines allowed organizations and role.
- The initial app currently selects the user's first membership; multi-workspace selection is not implemented. Do not assume the current UI supports arbitrary organization switching.
- External provider account identifiers are mapped to organizations in server-controlled integration records.
- n8n receives a tenant ID only as context for an already-authorized event. It must never be able to select another tenant by editing the payload.
- Any callback that changes state re-fetches the target record and its tenant in the application layer; it does not trust n8n's claimed tenant.
- Database RLS remains enabled for user-scoped access. Privileged server operations require narrow, reviewed service functions and audit logging.

## 7. Sensitive operations and approval gates

| Operation | Required enforcement |
|---|---|
| Read catalogue/availability | Application query scoped to authorized organization |
| Draft AI response or campaign | AI output treated as untrusted proposal; validate against approved business data |
| Send customer message | Consent/opt-out, channel policy, rate limit, tenant and human-handoff checks |
| Create/modify order | Server-side price, stock and state validation; idempotent operation |
| Mark payment verified | Verified provider signature plus provider API/status confirmation as required; idempotent payment reference |
| Launch/pause campaign or change material budget | Owner approval, spend cap, role check and audit record |
| Change integration credentials | Owner/admin authorization; secret never returned to browser or logs |

No AI model or n8n workflow can independently grant itself permission or bypass an approval state.

## 8. Observability and privacy

Carry `event_id`, `correlation_id`, workflow name and n8n execution ID across logs where available. Log timestamps, status, attempt count, provider category and sanitized error codes. Redact authorization headers, secrets, raw payment details and message content unless a narrowly justified, access-controlled support feature requires it. Define retention and deletion periods before production. Alert on dead-letter events, repeated failures, signature failures and unusual dispatch volume.

## 9. Local development versus production

Current local n8n is available at `http://localhost:5678` only while the user's machine and Docker Desktop are running. It has no externally reachable webhook URL. Do not expose this development editor directly to the internet.

Before testing a real external provider webhook, configure a temporary HTTPS tunnel with an explicit expiry and a separate development credential; do not use production credentials. Production requires an always-on deployment, HTTPS, stable webhook URL, managed secrets, backups, monitoring and a documented recovery procedure.

## 10. Implementation sequence and acceptance criteria

1. Add integration/account mapping and durable event/outbox/inbox schema with RLS and constraints.
2. Implement provider-specific webhook routes with signature/handshake verification and tenant resolution.
3. Implement a server-side dispatcher with environment-specific n8n authentication, bounded retries and replay protection.
4. Add narrowly scoped internal callback endpoints for approved state transitions.
5. Build one non-financial vertical-slice workflow and test duplicate delivery, invalid signature, unknown tenant, stale timestamp, timeout, n8n outage and replay.
6. Add financial/payment workflows only after provider-specific verification and idempotency tests pass.

This contract is considered implemented only when the code, migrations, automated tests and local integration test prove these behaviors. Documentation alone does not make webhook security or delivery guarantees operational.
