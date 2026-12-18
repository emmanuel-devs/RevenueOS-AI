# Supabase development setup

## Environments

- Development project: `revenueos-ai-dev`
- Project URL: configure locally as `NEXT_PUBLIC_SUPABASE_URL`.
- Use the Supabase publishable/anon key as `NEXT_PUBLIC_SUPABASE_ANON_KEY` only where the client SDK requires it. RLS remains mandatory.
- Keep secret/service-role keys server-side only. Never commit keys or database passwords.
- Create a separate Supabase project for production before launch; do not use the development project for real customer data.

## Migrations

Schema changes are versioned in `supabase/migrations`. Do not create tables manually in the Dashboard.

Install and authenticate the Supabase CLI, link the local repository to the development project, then apply migrations:

```powershell
npx supabase login
npx supabase link --project-ref ocvtfrpinjvhlzltwyab
npx supabase db push
```

The CLI may prompt for the database password when linking. Enter it in the terminal prompt; do not paste it into chat, source files, or command history.

To inspect migration status:

```powershell
npx supabase migration list
```

## Initial schema

The first migration creates:

- `organizations`: tenant records, with the creator recorded.
- `memberships`: user-to-organization relationships and roles (`owner`, `admin`, `operator`, `analyst`).
- `business_profiles`: initial business settings scoped to an organization.
- RLS policies and helper functions for membership and role checks.

Creating an organization automatically creates an `owner` membership for its creator. Client-side membership writes are intentionally not allowed yet; invitation and role-management flows belong in the authenticated server-side implementation.

## Important limitations

- This migration is a foundation, not proof of complete tenant isolation. Add automated RLS tests and verify cross-tenant reads/writes before marking P1-06 complete.
- Do not use the Supabase service-role key in browser code. Service-role access bypasses RLS.
- Do not store provider credentials in `business_profiles`; integrations will use a dedicated encrypted/server-side credential design.
