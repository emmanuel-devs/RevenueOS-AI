# Supabase development setup

## Environments

- Current hosted development project: `RevenueOS-AI`
- Project reference: `ocvtfrpinjvhlzltwyab`
- Project URL: `https://ocvtfrpinjvhlzltwyab.supabase.co`
- Region: Central EU (Frankfurt).

Use this project for development and portfolio testing only. Use mock/test records rather than real customer data. Create a separate Supabase project for production before launch.

Configure the project URL locally as `NEXT_PUBLIC_SUPABASE_URL`. Use the project's publishable key in client-side configuration where the Supabase client requires it (or the legacy anon key if that is what the project currently exposes). RLS remains mandatory.

Keep secret/service-role keys and database passwords server-side only. Never commit keys or database passwords.

## CLI installation and migrations

The Supabase CLI is installed globally through Scoop on the current Windows development machine. Use the `supabase` command directly; do not install the npm `supabase` package as a project dependency.

Authenticate and link the local repository:

```powershell
supabase login
supabase link --project-ref ocvtfrpinjvhlzltwyab
```

Schema changes are versioned in `supabase/migrations`. Do not create or modify application tables manually in the Dashboard.

Preview pending migrations against the linked hosted project:

```powershell
supabase db push --remote --dry-run
```

Apply pending migrations to the linked hosted project:

```powershell
supabase db push --remote
```

Inspect local and remote migration history:

```powershell
supabase migration list --remote
```

The CLI may prompt for the database password when linking. Enter it only in the terminal prompt; do not paste it into chat, source files, or command history.

The local Supabase stack is not required for these remote commands. Commands that target the local stack require the local Supabase services (typically started through Docker).

## Initial schema

The first migration creates:

- `organizations`: tenant records, with the creator recorded.
- `memberships`: user-to-organization relationships and roles (`owner`, `admin`, `operator`, `analyst`).
- `business_profiles`: initial business settings scoped to an organization.
- RLS policies and helper functions for membership and role checks.

Creating an organization automatically creates an `owner` membership for its creator. Client-side membership writes are intentionally not allowed yet; invitation and role-management flows belong in the authenticated server-side implementation.

## Important limitations

- The initial migration has been applied to the hosted development project and its migration version is synchronized with the local migration history.
- This migration is a foundation, not proof of complete tenant isolation. Add automated RLS tests and verify cross-tenant reads/writes before marking P1-06 complete.
- Do not use the Supabase service-role key in browser code. Service-role access bypasses RLS.
- Do not store provider credentials in `business_profiles`; integrations will use a dedicated encrypted/server-side credential design.
- The CLI-generated `supabase/.temp/` directory contains local metadata and must not be committed.
