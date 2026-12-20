# RevenueOS AI — Architecture Decision Records

This file records decisions and constraints that shape implementation. New decisions should include context, decision, consequences and status.

## ADR-001 — Supabase is the system of record

- **Status:** Accepted
- **Decision:** Supabase/PostgreSQL owns canonical tenant, customer, catalogue, order, payment, integration-event and audit data. n8n execution history is operational diagnostics, not canonical business state.
- **Context:** Workflows can retry, time out or be manually replayed. Durable business state must remain independent of workflow execution.
- **Consequences:** Critical events require durable database records and idempotent state transitions. n8n cannot be the only place where an order or payment status exists.

## ADR-002 — Next.js owns user and tenant authorization

- **Status:** Accepted
- **Decision:** User-facing operations pass through authenticated Next.js server routes/actions. The server derives user identity from the verified Supabase session and organization access from membership records. Client-supplied organization IDs are never sufficient authorization.
- **Context:** The platform is multi-tenant and has role-based access.
- **Consequences:** The browser does not call privileged n8n webhooks directly. n8n callbacks to the app use a separate service identity and narrow application endpoints that re-fetch resource ownership.

## ADR-003 — Provider webhooks terminate at verified application ingress

- **Status:** Accepted
- **Decision:** External Meta, WhatsApp and payment-provider webhooks enter through provider-specific application endpoints. The application verifies signatures/handshakes, validates payloads, resolves the tenant from trusted integration mappings and durably accepts normalized events before asynchronous processing.
- **Context:** Direct provider-to-n8n delivery would place tenant resolution, signature verification and critical authorization in workflow configuration.
- **Consequences:** Provider ingress routes and integration mappings must be implemented before connecting real providers. Webhook requests should acknowledge quickly after durable acceptance.

## ADR-004 — n8n orchestrates; it does not authorize or own financial truth

- **Status:** Accepted
- **Decision:** n8n coordinates asynchronous workflows and provider calls. Server-side application services and database constraints enforce permissions, approvals, prices, inventory, order transitions and verified payment state.
- **Context:** Workflow prompts and editable workflow graphs are not an adequate security boundary.
- **Consequences:** n8n uses narrow authenticated callbacks for business-state changes and does not receive the Supabase service-role key.

## ADR-005 — Asynchronous events use durable delivery and idempotency

- **Status:** Accepted
- **Decision:** Before production event-driven workflows, implement a transactional outbox/inbox or equivalent durable event ledger with unique deduplication keys, bounded retries, dead-letter handling and auditable replay.
- **Context:** Provider retries, network timeouts and n8n restarts can deliver the same event more than once or leave delivery outcomes unknown.
- **Consequences:** Event schemas, constraints and failure behavior must be tested before high-impact workflows. A webhook 2xx means accepted, not completed.

## ADR-006 — Local n8n is development-only

- **Status:** Accepted
- **Decision:** The current Docker Compose stack is localhost-only and may be unavailable whenever the host machine is off. External webhook tests require a temporary HTTPS tunnel; production requires an always-on secured deployment.
- **Context:** The current n8n environment is running on the developer's Windows machine.
- **Consequences:** Do not register the local localhost URL as a live Meta/payment webhook or represent local automations as continuously running.

## ADR-007 — Use Supabase Cron to trigger bounded outbox dispatch (proposed)

- **Status:** Proposed — deployment URL and production credentials required before activation.
- **Decision:** Prefer Supabase Cron (`pg_cron`) plus `pg_net` to invoke the existing authenticated Next.js `POST /api/internal/events/dispatch` endpoint. Store the production application URL and a dedicated dispatch bearer secret in Supabase Vault; the scheduled SQL reads them from Vault at invocation time. Do not put either value in a migration, workflow export, source control, or browser code.
- **Context:** RevenueOS already uses hosted Supabase as its system of record, while the Next.js hosting provider has not yet been selected. Supabase Cron can schedule SQL and HTTP requests without depending on a Vercel-specific deployment. The dispatch endpoint is already bounded to 20 events per call and requires a high-entropy bearer secret. Outbox claims use `FOR UPDATE SKIP LOCKED` and fenced lease tokens, so concurrent scheduler invocations cannot settle another worker's lease.
- **Consequences:** Start with a one-minute schedule only after a stable HTTPS production app URL is available and the route is deployed. Monitor `cron.job_run_details` and `net._http_response`/the documented pg_net response view, as Cron's SQL run records request enqueueing rather than guaranteeing the remote application accepted or completed the batch. Keep the app route's safe response summary and outbox/automation telemetry as the operational truth. Disable the job immediately if the endpoint is unavailable or repeated failures occur. Local development continues to use manual PowerShell invocation; never schedule localhost or the temporary n8n `/webhook-test/` URL.
- **Alternatives considered:** Vercel Cron/Schedules is a good option if the app is deployed on Vercel, but the project has no Vercel deployment/configuration yet and the new Schedules product has plan-dependent timing/jitter and deployment coupling. A self-hosted cron container would add another always-on service to operate. Revisit this ADR if the production hosting choice changes.

