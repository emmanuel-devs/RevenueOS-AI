# RevenueOS AI — Project Roadmap

**Project status:** Phase 1 — Platform foundation
**Tracker updated:** 2026-12-20
**Rule:** A task is complete only when its deliverable exists and its acceptance checks have passed.

## Product goal

Build a reusable, multi-business AI growth and revenue operations platform. The first pilot targets fashion/e-commerce, Meta Ads and WhatsApp. The system will connect advertising, AI-assisted sales conversations, CRM, follow-ups, verified payments, fulfillment and analytics.

## Development phases

| Phase | Scope | Status |
|---|---|---|
| 1. Platform foundation | Repository, architecture, app scaffold, Supabase schema/auth/RLS, n8n development setup, initial dashboard | In progress |
| 2. AI advertising engine | Meta connection, campaign planning, creative generation, approval, launch guardrails, reporting and controlled optimization | Not started |
| 3. AI sales agent | WhatsApp integration, inbound messages, catalogue-grounded answers, qualification, escalation | Not started |
| 4. CRM and customer intelligence | Customer profiles, conversation history, consent, identity resolution and segmentation | Not started |
| 5. Sales and operations | Orders, verified payments, follow-ups, retention and fulfillment notifications | Not started |
| 6. Analytics and production readiness | Revenue/ad analytics, attribution, end-to-end tests, monitoring, backups, deployment and onboarding | Not started |

## Phase 1 task tracker

| ID | Task | Deliverable / acceptance criteria | Status |
|---|---|---|---|
| P1-01 | Inspect and baseline repository | Confirm owner, default branch, existing files and working tree; preserve existing content | Complete |
| P1-02 | Define system architecture | Architecture document covering boundaries, data, integrations, security and open decisions | Complete — baseline documented; open decisions tracked |
| P1-03 | Define staged roadmap | This roadmap with task IDs, acceptance criteria and honest statuses | Complete |
| P1-04 | Choose app scaffold conventions | Next.js 15.5.31, React 19.1.1, TypeScript 5.9.3, Tailwind CSS 3.4.17; npm scripts and dependency policy recorded | Complete |
| P1-05 | Scaffold Next.js application | App scaffold, responsive dashboard, local start smoke test and production build verified | Complete — dashboard opened locally; production build passed |
| P1-06 | Define Supabase environments and schema | Hosted Supabase project configured; versioned migration applied; organizations, memberships, business profiles, roles and initial RLS policies created; setup documented; core cross-tenant isolation checks pass | Complete — hosted migration applied and remote history synchronized; disposable two-user RLS test passed 8/8 checks. Test data and disposable Auth users deleted. Scope: initial tables and tested operations only; expand tests as schema and roles grow |
| P1-07 | Implement authentication and tenant authorization | Sign-in flow, server-side membership checks and RLS tests prove cross-tenant isolation | Complete — signup/email confirmation/sign-in, workspace onboarding, session persistence, server-side workspace membership lookup and role display verified locally. Initial two-user RLS suite passed 8/8. Broader role and future-table coverage remains required as the product expands |
| P1-08 | Establish n8n development environment | Docker Compose stack with pinned n8n image, dedicated PostgreSQL, persistent volumes, localhost-only editor, generated local secrets and setup/runbook; verify workflow execution and persistence across restart | Complete — n8n 3.6.8 and PostgreSQL 16 started locally; PostgreSQL health check passed; owner account created; Manual Trigger → Edit Fields test workflow executed successfully; after `docker compose down` (without `-v`) and restart, both the owner account and test workflow persisted |
| P1-09 | Connect app to Supabase | Server-side and browser-safe clients configured correctly; health check works without exposing secrets | Complete — browser/server clients use the publishable key; authenticated server actions and workspace lookup use the user session; no service-role key is used by the app |
| P1-10 | Build initial dashboard shell | Responsive dashboard shell, navigation and honest empty states | Complete — authenticated workspace context, visible owner role and Nigeria-local dynamic date verified |
| P1-11 | Phase 1 verification | Setup instructions followed locally; lint, typecheck, build, dependency audit and dev-server smoke test pass | Complete — live signup/login/onboarding/session smoke test passed; production build passed including lint and type validation; earlier npm audit reported 0 vulnerabilities |\n| P1-12 | Define n8n integration contract and secure webhook boundary | Document system responsibilities, provider ingress, internal service authentication, tenant resolution, versioned event envelope, idempotency, durable delivery, retries, dead-letter handling, audit and implementation acceptance criteria | Complete — `docs/N8N-INTEGRATION-CONTRACT.md` and ADR-001–006 define the design. |\n| P1-13 | Implement durable integration event database foundation | Tenant-scoped connection, event, outbox, inbox and automation-run tables; atomic outbox trigger; constraints, indexes, RLS and cross-tenant/idempotency tests | Complete — both migrations applied and synchronized; hosted SQL validation, atomic outbox creation, duplicate source-event/idempotency rejection and cleanup passed. Runtime authenticated isolation suite passed 20/20 checks across all five tables using two temporary owner accounts: each user read their own records and neither could read the other's records. Temporary organizations and Auth users were deleted |
| P1-14 | Implement secure application event ingress and dispatch services | Server-side provider webhook verification and tenant resolution; validated event persistence; authenticated n8n dispatch; safe outbox claiming, retries, idempotency and audit; automated tests for authorization and failure paths | In progress — event acceptance service and 7 unit tests verified; fenced outbox migration applied to hosted Supabase; function permissions, RLS and lease constraint verified; 7/7 transactional SQL tests passed for initial claim, lease replacement, stale-token rejection, valid completion, retry backoff and dead-letter after five attempts. Server-only HMAC-signed dispatcher and 6 dispatcher tests also pass; simultaneous two-worker claim test passed against hosted Supabase. Signed internal receipt endpoint verifies exact-body HMAC and timestamp tolerance, checks canonical event/tenant data, and persists idempotent inbox receipts; 8 endpoint tests passed locally. Local n8n raw-body forwarder passed valid-signature, durable inbox persistence and duplicate-delivery tests. The bearer-authenticated bounded dispatch endpoint passed its 6 route tests, and a live authenticated local dispatch returned HTTP 200 with one event delivered; Supabase confirmed outbox `delivered` and inbox `received`. One failed attempt while the n8n test listener was inactive was safely retried; final attempt_count was 2. Temporary test records were deleted and all five cleanup counts verified zero. Full local verification after adding the Meta WhatsApp adapter passed 36/36 tests across five files, lint, typecheck and production build. The WhatsApp route tests cover GET verification, raw-body HMAC, message/status normalization, tenant-mapped persistence, duplicates and failure responses. A new immutable `event_delivery_audit` migration records queued, claimed, retry-scheduled, delivered and dead-lettered outbox transitions transactionally; it is committed but still requires hosted migration application and SQL verification. Remaining: audit migration verification, authorized dead-letter inspection/replay, trusted recurring scheduler invocation after deployment, completion callbacks and end-to-end failure tests. |

## Working agreement

- Work on one task at a time; do not ask a coding agent to implement the entire platform in one prompt.
- Architecture, task breakdown, acceptance criteria and code review are managed in the project conversation.
- The coding agent implements larger code changes in a feature branch and reports changed files, commands and test results.
- Prefer pull requests for review. Do not merge until the implementation has been inspected and required checks pass.
- Never commit API keys, tokens, database passwords, service-role keys or real customer data.
- Keep workflows small and contracts documented. Do not put authorization or critical financial rules solely inside n8n or an LLM prompt.
- Record blockers and revise the roadmap when a decision changes.
- Do not mark generated code, unrun tests or unverified integrations as complete.

## Current next task

**P1-14 — Implement the secure application event ingress and dispatch services.**

Continue P1-14 in small, verifiable slices. The current code includes normalized event acceptance, a fenced outbox lease/retry migration, and an HMAC-signed server-only dispatcher. The hosted fenced-outbox migration is applied; permissions, RLS, lease constraint, seven transactional lifecycle assertions and simultaneous two-worker claim are verified. A signed internal receipt endpoint is implemented with automated tests. The full local test/lint/typecheck/build suite has passed (36/36 tests across five files). The n8n raw-body forwarder is imported and a live authenticated dispatch has been verified end-to-end with durable inbox receipt. The first Meta WhatsApp Cloud API webhook adapter is now implemented (GET verification handshake, raw-body HMAC-SHA256 POST verification, message/status normalization and trusted phone-number-ID tenant mapping) with automated tests; the full local suite, lint, typecheck and production build now pass. A transactional immutable outbox delivery audit migration is committed and awaits hosted application/verification; then add authorized dead-letter inspection/replay and workflow completion callbacks. A recurring scheduler remains deferred until the app has an always-on HTTPS deployment. Provider-specific webhook adapters, durable audit/replay, completion callbacks and end-to-end tests remain required. Keep authorization and critical business rules in server-side application services and the database, not solely inside n8n. The verified local n8n stack is available at `http://localhost:5678` only while Docker Desktop and the host machine are running.
