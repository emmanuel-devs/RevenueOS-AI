# RevenueOS AI — Project Roadmap

**Project status:** Phase 1 — Platform foundation
**Tracker updated:** 2026-12-19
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
| P1-06 | Define Supabase environments and schema | Hosted Supabase project configured; versioned migration applied; organizations, memberships, business profiles, roles and initial RLS policies created; setup documented; core cross-tenant isolation checks pass | Complete — hosted migration applied and remote history synchronized; disposable two-user RLS test passed 8/8 checks (owner membership trigger, own-profile creation, cross-tenant organization/profile reads blocked, cross-tenant organization update blocked, direct client membership writes blocked). Test data and disposable Auth users deleted. Scope: initial tables and tested operations only; expand tests as schema and roles grow |
| P1-07 | Implement authentication and tenant authorization | Sign-in flow, server-side membership checks and RLS tests prove cross-tenant isolation | Not started |
| P1-08 | Establish n8n development environment | Reproducible local setup, persistent state, documented webhook access and credential handling | Not started |
| P1-09 | Connect app to Supabase | Server-side and browser-safe clients configured correctly; health check works without exposing secrets | Not started |
| P1-10 | Build initial dashboard shell | Responsive dashboard shell, navigation and honest empty states | Complete — UI scaffold committed; auth/organization context will be added in P1-07 |
| P1-11 | Phase 1 verification | Setup instructions followed locally; lint, typecheck, build, dependency audit and dev-server smoke test pass | Complete — local install, dashboard smoke test, lint, typecheck and production build passed; npm audit reports 0 vulnerabilities |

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

**P1-07 — Implement authentication and tenant authorization.**

The hosted Supabase project is configured, the initial tenant-foundation migration is applied, and the initial RLS checks passed 8/8 using two disposable authenticated users. The disposable test organizations and Auth users have been removed. Next: implement the application sign-in/session flow, server-side membership and role checks, and organization context; add broader authorization tests as those paths are implemented. Do not treat the initial RLS test as proof that every future table, role or API path is secure.
