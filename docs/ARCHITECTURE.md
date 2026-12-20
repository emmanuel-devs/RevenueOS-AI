# RevenueOS AI — Architecture Overview

**Status:** Baseline architecture; subject to revision through documented decisions.
**Last updated:** 2026-12-20

## 1. Product boundary

RevenueOS AI is a multi-tenant growth and revenue operations platform. It connects paid acquisition, customer conversations, customer records, order/payment operations, follow-ups, and business analytics.

The first pilot is a fashion/e-commerce business. The first supported acquisition and messaging stack is Meta Ads plus WhatsApp. The platform must remain modular so additional industries, channels, payment providers, and creative providers can be added without rewriting the core.

## 2. High-level system

```text
Business owner
    |
    v
Next.js dashboard (authenticated UI)
    |
    v
Application/API layer
    |--------------------|---------------------|
    v                    v                     v
Supabase/PostgreSQL   Integration adapters   n8n workflows
(auth, RLS, data)     (Meta, WhatsApp,       (orchestration,
                       payments, AI)          retries, schedules)
    |                    |                     |
    |--------------------|---------------------|
                         v
               External provider APIs
```

The dashboard and application layer own user-facing operations and authorization. Supabase/PostgreSQL is the system of record. n8n coordinates asynchronous and cross-provider workflows. External services are accessed through explicit adapters and verified webhooks.

## 3. Proposed technology baseline

- **Application:** Next.js App Router, TypeScript, React.
- **UI:** Tailwind CSS; use an accessible component system selected during implementation.
- **Data/auth:** Supabase PostgreSQL and Supabase Auth, with Row Level Security (RLS).
- **Automation:** n8n, initially self-hosted for development and deployed to an always-on managed environment for production.
- **AI:** OpenAI API behind server-side application interfaces; model/provider calls must not be exposed directly to the browser.
- **Initial channels:** Meta Marketing API and WhatsApp Cloud API. Instagram/Facebook messaging is a later integration after permissions and policy checks.
- **Payments:** provider adapter for Paystack and/or Flutterwave; payment status is derived from authenticated webhooks and server-side verification.
- **Hosting:** deployment target to be selected after the pilot's operational and cost requirements are known.

Exact dependency versions and hosting choices are implementation decisions and must be recorded when selected. No credentials or secrets belong in Git.

## 4. Application boundaries

### Web application
- Authenticated owner/team dashboard.
- Business and integration settings.
- Product catalogue management.
- Campaign planning and approval UI.
- Conversations, leads, customers, orders and analytics views.
- Server-side API routes/actions for authorized operations.

### Core application services
Keep business rules out of giant workflow prompts. Implement explicit services for:
- Tenant and membership authorization.
- Product/pricing/availability lookup.
- Campaign approval and budget guardrails.
- Lead/customer identity resolution.
- Order creation and state transitions.
- Payment event verification and idempotency.
- Consent, opt-out and message eligibility.
- Audit events and operational logging.

### n8n orchestration
Use small, named workflows with documented inputs/outputs. Workflows may coordinate services and providers but must not become the only location where core business rules or authorization live.

Initial workflow families:
1. Onboarding and integration health.
2. Campaign planning, approval, launch and reporting.
3. Inbound lead/message processing and AI response.
4. Customer/CRM enrichment and follow-up scheduling.
5. Order, payment and fulfillment events.
6. Analytics aggregation, error handling and alerts.

Each workflow must define its trigger, input contract, output contract, retry behavior, idempotency strategy, failure path, and required credentials.

## 5. Tenant and data model

Every tenant-owned record must carry an `organization_id` directly or be reachable through a tenant-owned parent with enforceable database policies.

Initial entities (not yet implemented):
- `organizations`: business/tenant records.
- `memberships`: user-to-organization roles.
- `integrations`: provider connections and non-secret configuration metadata.
- `products`: catalogue, price, availability and product status.
- `customers`: normalized customer identity and consent state.
- `leads`: acquisition source, qualification and pipeline status.
- `conversations` and `messages`: channel threads and message history.
- `campaigns` and `ad_metrics`: campaign metadata and performance snapshots.
- `creative_assets`: generated or uploaded assets and provenance.
- `orders` and `order_items`: commercial transactions.
- `payments`: provider references and verified payment state.
- `followups`: scheduled, eligible customer communications.
- `tasks`: human handoffs and fulfillment work.
- `audit_logs`: security-sensitive and business-critical actions.
- `automation_runs`: workflow execution references and outcomes.

Use UUID primary keys, timestamps, explicit status fields, foreign keys, appropriate unique constraints, and indexes based on query patterns. Define money with integer minor units plus ISO currency code; do not use floating-point values for financial amounts.

Cross-channel identity matching must rely on verified channel identifiers or explicit user-confirmed links, not display names alone.

## 6. Security, safety and reliability requirements

1. **Tenant isolation:** enable RLS on tenant-owned tables. Derive organization access from authenticated membership, never trust a client-supplied organization ID by itself.
2. **Least privilege:** keep Supabase service-role keys and provider credentials server-side. Never expose them in client bundles, logs, or Git.
3. **Human approval:** campaign launch and material budget changes require explicit owner approval in the initial release. Enforce spend caps and audit approvals.
4. **Truthful sales:** AI responses must use current approved catalogue/business data. The model cannot invent stock, prices, discounts, order status, or payment status.
5. **Payment integrity:** verify webhook signatures and, where appropriate, confirm transactions with the provider API. Make webhook processing idempotent. Never treat screenshots or chat claims as payment evidence.
6. **Messaging compliance:** store consent/source and opt-out state; enforce channel policies, rate limits and human escalation.
7. **Prompt and data boundaries:** treat customer messages and retrieved content as untrusted input. Do not let them override system policy or invoke privileged operations without server-side authorization.
8. **Observability:** correlate requests and workflow runs; record safe operational metadata, failures and retries without leaking secrets or unnecessary personal data.
9. **Resilience:** use bounded retries, dead-letter/error handling, idempotency keys and explicit state transitions for critical operations.
10. **Data protection:** define retention, export, deletion and backup procedures before production onboarding.

## 7. Event and integration conventions

Use versioned, documented event contracts. The full event envelope, provider ingress rules, service authentication, tenant resolution, outbox/inbox delivery, idempotency, retries, audit and acceptance sequence are specified in [N8N-INTEGRATION-CONTRACT.md](./N8N-INTEGRATION-CONTRACT.md). The initial tenant-scoped connection/event/outbox/inbox/automation-run schema is defined in [INTEGRATION-EVENT-DATA-MODEL.md](./INTEGRATION-EVENT-DATA-MODEL.md); hosted application and acceptance verification remain pending. A representative internal event envelope:

```json
{
  "event_id": "uuid",
  "event_type": "order.payment_verified",
  "event_version": 1,
  "occurred_at": "ISO-8601 timestamp",
  "organization_id": "uuid",
  "correlation_id": "uuid",
  "data": {}
}
```

This is an illustrative contract, not an implemented endpoint. Events that trigger financial or customer-facing actions must be authenticated, validated, deduplicated and authorized.

## 8. AI operating rules

AI may classify, summarize, draft, recommend and select from approved actions. Deterministic application services enforce permissions, prices, discounts, inventory, payment status, budgets and order transitions.

For any tool/action call:
- Validate arguments against a schema.
- Check tenant membership and role server-side.
- Apply business rules and limits.
- Require human approval where specified.
- Persist an audit record.
- Return a structured success/failure result.

## 9. Initial pilot acceptance scenario

A user sees an approved Meta campaign, starts a WhatsApp conversation, receives a response grounded in the business catalogue, places an order, pays through a supported provider, and triggers verified fulfillment notification. The owner can inspect the customer, conversation, order, payment state and campaign outcome in the dashboard.

The pilot is not complete until this flow is tested end-to-end, including duplicate webhooks, failed provider calls, opt-outs, unauthorized tenant access and human handoff.

## 10. Open decisions

These decisions must be resolved with evidence during Phase 1 rather than guessed:
- Exact Next.js, Node.js and package-manager versions.
- Supabase project region and environment separation.
- n8n local Docker configuration and production hosting.
- Authentication and organization membership onboarding flow.
- Whether the first pilot uses Paystack, Flutterwave or both.
- Meta app/business verification, permissions and review requirements.
- Approved WhatsApp onboarding and template-message requirements.
- Logging, backup, retention and deployment providers.

See [Architecture Decision Records](./DECISIONS.md) for decisions as they are made.
