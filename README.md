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

## Planned technology

- **Web application:** Next.js and Tailwind CSS
- **Database and authentication:** Supabase / PostgreSQL
- **Workflow orchestration:** n8n
- **AI services:** OpenAI API, behind provider-independent application interfaces where practical
- **Advertising and messaging:** Meta Marketing API, Meta Graph API, and WhatsApp Cloud API
- **Payments:** Paystack and/or Flutterwave, with server-side verification
- **Version control:** GitHub

Provider access, permissions, costs, and platform policies will be validated before each integration is treated as production-ready.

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
**Implementation status:** Planning and repository initialization  
**Completed implementation tasks:** None yet

See [the project roadmap](docs/PROJECT-ROADMAP.md) and [the architecture overview](docs/ARCHITECTURE.md) for the staged plan and system boundaries.

## Local development

The application setup instructions will be added after the initial framework and environment configuration are established. Never commit API keys, access tokens, service-role keys, database passwords, or environment files.
