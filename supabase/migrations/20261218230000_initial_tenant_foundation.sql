-- RevenueOS AI: initial multi-tenant foundation
-- Apply with Supabase CLI migrations. Do not run ad-hoc production SQL.

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'operator'
    check (role in ('owner', 'admin', 'operator', 'analyst')),
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index memberships_user_id_idx on public.memberships(user_id);
create index memberships_organization_id_idx on public.memberships(organization_id);

create table public.business_profiles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  business_name text not null check (char_length(trim(business_name)) between 2 and 160),
  industry text,
  country_code char(2),
  default_currency char(3) not null default 'NGN',
  timezone text not null default 'Africa/Lagos',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- SECURITY DEFINER avoids recursive RLS evaluation when policies inspect memberships.
create or replace function public.is_org_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = target_organization_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_org_role(
  target_organization_id uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = target_organization_id
      and m.user_id = (select auth.uid())
      and m.role = any(allowed_roles)
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.has_org_role(uuid, text[]) from public;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;

-- Creating an organization automatically makes its creator the owner.
create or replace function public.add_organization_creator_as_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.memberships (organization_id, user_id, role)
  values (new.id, new.created_by, 'owner');
  return new;
end;
$$;

create trigger organizations_add_creator_as_owner
after insert on public.organizations
for each row execute function public.add_organization_creator_as_owner();

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.business_profiles enable row level security;

create policy "organization members can read their organizations"
on public.organizations for select to authenticated
using (public.is_org_member(id));

create policy "authenticated users can create organizations for themselves"
on public.organizations for insert to authenticated
with check (created_by = (select auth.uid()));

create policy "organization admins can update their organizations"
on public.organizations for update to authenticated
using (public.has_org_role(id, array['owner', 'admin']))
with check (public.has_org_role(id, array['owner', 'admin']));

create policy "members can read memberships in their organizations"
on public.memberships for select to authenticated
using (
  user_id = (select auth.uid())
  or public.has_org_role(organization_id, array['owner', 'admin'])
);

-- Membership writes are intentionally not exposed to clients in this foundation migration.
-- A server-authorized invitation/membership service will be added with authentication.

create policy "organization members can read business profiles"
on public.business_profiles for select to authenticated
using (public.is_org_member(organization_id));

create policy "organization admins can create business profiles"
on public.business_profiles for insert to authenticated
with check (public.has_org_role(organization_id, array['owner', 'admin']));

create policy "organization admins can update business profiles"
on public.business_profiles for update to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']))
with check (public.has_org_role(organization_id, array['owner', 'admin']));

create policy "organization owners can delete business profiles"
on public.business_profiles for delete to authenticated
using (public.has_org_role(organization_id, array['owner']));

-- Keep timestamps consistent for mutable records.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger organizations_set_updated_at
before update on public.organizations
for each row execute function public.set_updated_at();

create trigger business_profiles_set_updated_at
before update on public.business_profiles
for each row execute function public.set_updated_at();
