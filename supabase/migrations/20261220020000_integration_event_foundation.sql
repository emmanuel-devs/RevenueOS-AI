-- RevenueOS AI: durable integration event foundation
-- Events are tenant-scoped and immutable to client roles. The outbox row is
-- created in the same transaction as each accepted integration event.

create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider ~ '^[a-z][a-z0-9_]{1,47}$'),
  provider_account_id text not null check (char_length(trim(provider_account_id)) between 1 and 255),
  status text not null default 'pending'
    check (status in ('pending', 'connected', 'error', 'disabled')),
  display_name text,
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config) = 'object'),
  last_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (provider, provider_account_id)
);

create index integration_connections_organization_idx
  on public.integration_connections(organization_id, created_at desc);
create index integration_connections_provider_status_idx
  on public.integration_connections(provider, status);

create table public.integration_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  integration_connection_id uuid,
  event_type text not null check (event_type ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$'),
  event_version integer not null default 1 check (event_version > 0),
  source_system text not null check (source_system ~ '^[a-z][a-z0-9_]{1,47}$'),
  source_event_id text,
  source_dedupe_key text not null check (char_length(trim(source_dedupe_key)) between 1 and 512),
  idempotency_key text not null check (char_length(trim(idempotency_key)) between 1 and 512),
  correlation_id uuid not null default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, source_system, source_dedupe_key),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, integration_connection_id)
    references public.integration_connections(organization_id, id)
    on delete restrict
);

create index integration_events_organization_time_idx
  on public.integration_events(organization_id, occurred_at desc);
create index integration_events_type_time_idx
  on public.integration_events(organization_id, event_type, occurred_at desc);
create index integration_events_correlation_idx
  on public.integration_events(correlation_id);

create table public.event_outbox (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'delivered', 'dead_letter')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  available_at timestamptz not null default now(),
  locked_at timestamptz,
  delivered_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id),
  foreign key (organization_id, event_id)
    references public.integration_events(organization_id, id)
    on delete cascade
);

create index event_outbox_pending_idx
  on public.event_outbox(available_at, created_at)
  where status = 'pending';
create index event_outbox_organization_status_idx
  on public.event_outbox(organization_id, status, created_at desc);

-- The event and its outbox delivery record are committed atomically.
create or replace function public.enqueue_integration_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.event_outbox (organization_id, event_id)
  values (new.organization_id, new.id);
  return new;
end;
$$;

revoke all on function public.enqueue_integration_event() from public;
create trigger integration_events_enqueue_outbox
after insert on public.integration_events
for each row execute function public.enqueue_integration_event();

create table public.event_inbox (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  consumer_name text not null check (char_length(trim(consumer_name)) between 1 and 120),
  idempotency_key text not null check (char_length(trim(idempotency_key)) between 1 and 512),
  status text not null default 'received'
    check (status in ('received', 'processing', 'completed', 'failed')),
  received_at timestamptz not null default now(),
  completed_at timestamptz,
  last_error_code text,
  unique (organization_id, consumer_name, event_id),
  unique (organization_id, consumer_name, idempotency_key),
  foreign key (organization_id, event_id)
    references public.integration_events(organization_id, id)
    on delete cascade
);

create index event_inbox_organization_status_idx
  on public.event_inbox(organization_id, status, received_at desc);

create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid,
  workflow_name text not null check (char_length(trim(workflow_name)) between 1 and 160),
  n8n_execution_id text,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'dead_letter')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  started_at timestamptz,
  finished_at timestamptz,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, event_id)
    references public.integration_events(organization_id, id)
    on delete cascade
);

create unique index automation_runs_n8n_execution_unique
  on public.automation_runs(n8n_execution_id)
  where n8n_execution_id is not null;
create index automation_runs_organization_status_idx
  on public.automation_runs(organization_id, status, created_at desc);
create index automation_runs_event_idx
  on public.automation_runs(event_id)
  where event_id is not null;

-- Tenant members can inspect operational metadata only when they are owners
-- or admins. Client roles cannot insert, update or delete integration records.
alter table public.integration_connections enable row level security;
alter table public.integration_events enable row level security;
alter table public.event_outbox enable row level security;
alter table public.event_inbox enable row level security;
alter table public.automation_runs enable row level security;

create policy "organization admins can read integration connections"
on public.integration_connections for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy "organization admins can read integration events"
on public.integration_events for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy "organization admins can read event outbox"
on public.event_outbox for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy "organization admins can read event inbox"
on public.event_inbox for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy "organization admins can read automation runs"
on public.automation_runs for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']));

-- Explicit grants: authenticated users are read-only and still subject to RLS.
-- Server-side service operations use the service_role key only in trusted
-- server environments; it must never be sent to browsers or n8n workflows.
revoke all on public.integration_connections, public.integration_events,
  public.event_outbox, public.event_inbox, public.automation_runs
  from anon, authenticated;
grant select on public.integration_connections, public.integration_events,
  public.event_outbox, public.event_inbox, public.automation_runs
  to authenticated;
grant all on public.integration_connections, public.integration_events,
  public.event_outbox, public.event_inbox, public.automation_runs
  to service_role;

create trigger integration_connections_set_updated_at
before update on public.integration_connections
for each row execute function public.set_updated_at();

create trigger event_outbox_set_updated_at
before update on public.event_outbox
for each row execute function public.set_updated_at();

create trigger automation_runs_set_updated_at
before update on public.automation_runs
for each row execute function public.set_updated_at();
