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
| P1-14 | Implement secure application event ingress and dispatch services | Provider webhook verification and tenant resolution; validated event persistence; authenticated n8n dispatch; safe outbox claiming/retries/idempotency; immutable lifecycle audit; tenant-scoped audit visibility; authorized dead-letter inspection/replay; workflow completion callbacks; automated authorization and failure-path tests | In progress — normalized event acceptance, fenced outbox leases/retries, authenticated bounded dispatch, signed idempotent receipt endpoint and WhatsApp webhook adapter are implemented. Hosted immutable audit migration and append-only protections are verified. Local n8n signed receipt, duplicate handling and authenticated dispatch/retry/delivery were verified. Tenant-scoped read-only audit API/UI is implemented; owner page access, ordinary operator denial and cross-tenant isolation were verified. Owner/admin authorization is enforced server-side and by RLS; a simulated operator saw zero audit rows, and a simulated user without workspace membership saw zero memberships and zero audit rows. Local suite: 42/42 tests; lint, typecheck and production build passed. Remaining: authorized dead-letter inspection and fenced replay, workflow completion callbacks/reconciliation, additional provider adapters and end-to-end failure tests. Recurring scheduler remains deferred until an always-on HTTPS deployment exists. |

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

**P1-14 — Continue secure event operations.**

Tenant-scoped audit visibility is implemented and verified. The authenticated owner can load the read-only Event audit page. Database RLS checks confirmed that an ordinary `operator` membership cannot read audit records and that a simulated authenticated user with no Bricks & Frame membership cannot read its memberships or audit records. The tests ran in rollback-only transactions; no test rows or membership changes were retained. The audit API derives the workspace from the authenticated user's membership, applies owner/admin authorization, and queries only that organization. The local suite passed 42/42 tests; lint, typecheck and production build passed.

Next implement authorized dead-letter inspection and replay using the existing fenced claim/lease lifecycle, followed by workflow completion callbacks and reconciliation. Do not manually reset outbox rows or bypass lease-token fencing. Additional provider adapters and end-to-end failure tests remain required. A recurring scheduler remains deferred until an always-on HTTPS deployment exists. The local n8n stack is available at `http://localhost:5678` only while Docker Desktop and the host machine are running.
