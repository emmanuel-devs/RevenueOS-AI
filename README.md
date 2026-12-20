# RevenueOS AI

RevenueOS AI is a multi-business AI growth and revenue operations platform designed to connect advertising, customer conversations, CRM, sales operations, and business analytics.

The product is being developed in controlled, testable stages. Features are not considered complete until their implementation and verification are documented.

## Product direction

The initial pilot will focus on a fashion/e-commerce business using:

- Meta Ads for paid acquisition
- WhatsApp as the first customer conversation channel
- An AI sales assistant grounded in an approved product catalogue and business rules
- Customer records, lead tracking, order creation, and verified payment events
- A business dashboard for campaign and sales performance

The underlying platform is intended to support multiple businesses through tenant-isolated data and integrations.

## Technology

- **Web application:** Next.js 15, React 19, TypeScript
- **UI:** Tailwind CSS 3
- **Database and authentication:** Supabase / PostgreSQL
- **Workflow orchestration:** n8n (local Docker Compose development environment verified)
- **AI services:** OpenAI API, behind server-side application interfaces
- **Advertising and messaging:** Meta Marketing API and WhatsApp Cloud API
- **Payments:** Paystack and/or Flutterwave, with server-side verification

## Getting started

### Requirements

- Node.js 22 LTS
- npm 10 or later
- Git

### Install

```bash
git clone https://github.com/emmanuel-devs/RevenueOS-AI.git
cd RevenueOS-AI
npm install
```

### Configure environment

Copy the example environment file:

**Windows PowerShell**
```powershell
Copy-Item .env.example .env.local
```

**macOS / Linux**
```bash
cp .env.example .env.local
```

Set the Supabase project URL and publishable key in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
OPENAI_API_KEY=
```

The OpenAI key is optional until the relevant server-side AI feature is implemented. Never add secret/service-role keys to browser-exposed variables, and never commit `.env.local`.

### Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Quality checks

```bash
npm run lint
npm run typecheck
npm run build
```

## Repository structure

```text
src/
  app/
    auth/
    login/
    onboarding/
  components/
    auth-form.tsx
    dashboard-shell.tsx
  lib/
    auth/
    supabase/
supabase/
  migrations/
docs/
  ARCHITECTURE.md
  PROJECT-ROADMAP.md
scripts/
  test-tenant-rls.mjs
```

## Local n8n development

The local n8n + PostgreSQL stack is documented in [n8n/README.md](n8n/README.md). It uses Docker Compose, persistent named volumes, a dedicated database, and localhost-only editor access. Local startup, a basic workflow execution, and account/workflow persistence across restart have been verified. Create `n8n/.env` from `n8n/.env.example` before starting it. Never commit the generated secrets file.

## Core principles

1. Multi-tenant isolation: every business's data must be protected from other businesses.
2. Human approval: campaign launches and material budget changes require owner approval in the initial release.
3. Verified transactions: payment status must come from trusted provider callbacks or API checks, never from screenshots or AI assumptions.
4. Grounded sales responses: the AI must not invent prices, stock, discounts, or order status.
5. Safe messaging: respect consent, opt-outs, channel rules, and human escalation.
6. Observable automation: workflows must log outcomes, handle errors, and support retries safely.
7. Evidence-based progress: only tested deliverables are marked complete.

## Development status

**Current stage:** Phase 1 — Platform foundation  
**Completed foundation:** Next.js dashboard scaffold, hosted Supabase tenant schema and initial RLS policies, authentication, workspace onboarding, server-side workspace authorization, and authenticated dashboard shell.

**Verification:** Initial two-user RLS test suite passed 8/8 checks. Local signup, email confirmation, sign-in, workspace creation, session persistence and dashboard smoke tests passed. The latest production build passed, including lint and TypeScript validation. These checks cover the current foundation only; they do not certify future tables, integrations or production deployment.

See [the project roadmap](docs/PROJECT-ROADMAP.md), [the architecture overview](docs/ARCHITECTURE.md), [the n8n integration contract](docs/N8N-INTEGRATION-CONTRACT.md), and [Architecture Decision Records](docs/DECISIONS.md).
