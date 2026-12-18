# RevenueOS AI — Project Roadmap

**Project status:** Phase 1 — Platform foundation
**Tracker updated:** 2026-12-18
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
| P1-01 | Inspect and baseline repository | Confirm owner, default branch, existing files and working tree; preserve existing content | Complete — repository and README inspected |
| P1-02 | Define system architecture | Architecture document covering boundaries, data, integrations, security and open decisions | Complete — baseline documented; decisions remain open |
| P1-03 | Define staged roadmap | This roadmap with task IDs, acceptance criteria and honest statuses | Complete |
| P1-04 | Choose app scaffold conventions | Next.js 15.5.9, React 19.1.1, TypeScript 5.9.3, Tailwind CSS 3.4.17, Node.js 22 LTS, npm; lint/typecheck/build scripts defined | Complete — versions and conventions recorded in package.json and README |
| P1-05 | Scaffold Next.js application | App scaffold and dashboard committed; local start and production build verified | In progress — local install, lint, typecheck and production build passed; dev-server smoke test pending |
| P1-06 | Define Supabase environments and schema | SQL migrations for tenant, membership and initial core entities; local/staging setup documented | Not started |
| P1-07 | Implement authentication and tenant authorization | Sign-in flow, membership checks and RLS tests prove cross-tenant isolation | Not started |
| P1-08 | Establish n8n development environment | Reproducible local setup, persistent state, documented webhook access and credential handling | Not started |
| P1-09 | Connect app to Supabase | Server-side and browser-safe clients configured correctly; health check works without exposing secrets | Not started |
| P1-10 | Build initial dashboard shell | Responsive dashboard shell, navigation and honest empty states | In progress — UI scaffold committed and production build passed; auth/organization context comes in P1-07 |
| P1-11 | Phase 1 verification | Setup instructions followed from clean checkout; lint, typecheck, build and security checks pass | In progress — lint, typecheck and production build passed locally; dependency audit and dev-server smoke test remain |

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

**P1-05 / P1-11 — Finish local verification.**

The user has successfully run npm install, npm run lint, npm run typecheck and npm run build on Windows. Next, smoke-test the development server with npm run dev, inspect the dependency audit findings, and confirm the workspace-root warning is resolved before moving to Supabase schema and tenant security.
