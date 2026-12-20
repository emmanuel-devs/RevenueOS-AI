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
- **Database and authentication:** Supabase / PostgreSQL (tenant-foundation migration applied; application authentication is next)
- **Workflow orchestration:** n8n (next implementation stage)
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

The current dashboard uses demo/empty states and does not require provider credentials yet. Do not add real credentials until the relevant server-side integration is implemented. Never commit `.env.local`.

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
    globals.css
    layout.tsx
    page.tsx
  components/
    dashboard-shell.tsx
docs/
  ARCHITECTURE.md
  PROJECT-ROADMAP.md
```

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
**Implementation status:** Initial application scaffold verified locally; hosted Supabase tenant foundation applied and initial RLS checks passed (8/8). Application authentication and broader authorization coverage remain in progress.

See [the project roadmap](docs/PROJECT-ROADMAP.md) and [the architecture overview](docs/ARCHITECTURE.md).
