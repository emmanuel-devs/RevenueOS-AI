-- Track n8n execution outcomes separately from webhook receipt/outbox delivery.
-- One logical workflow execution is tracked per canonical event for the initial receiver.

create table public.workflow_executions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  workflow_name text not null check (char_length(trim(workflow_name)) between 1 and 160),
  n8n_execution_id text,
  status text not null default 'accepted'
    check (status in ('accepted', 'running', 'succeeded', 'failed', 'timed_out')),
  accepted_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  last_callback_at timestamptz,
  error_code text check (error_code is null or error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, event_id),
  foreign key (organization_id, event_id)
    references public.integration_events(organization_id, id)
    on delete restrict,
  check (
    (status in ('succeeded', 'failed', 'timed_out') and finished_at is not null)
    or status in ('accepted', 'running')
  )
);

create unique index workflow_executions_n8n_execution_unique
  on public.workflow_executions(n8n_execution_id)
  where n8n_execution_id is not null;

create index workflow_executions_reconciliation_idx
  on public.workflow_executions(status, accepted_at)
  where status in ('accepted', 'running');

create index workflow_executions_org_time_idx
  on public.workflow_executions(organization_id, accepted_at desc);

alter table public.workflow_executions enable row level security;

create policy "organization admins can read workflow executions"
on public.workflow_executions for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']));

revoke all on public.workflow_executions from public, anon, authenticated;
grant select on public.workflow_executions to authenticated;
grant all on public.workflow_executions to service_role;

create trigger workflow_executions_set_updated_at
before update on public.workflow_executions
for each row execute function public.set_updated_at();

-- A callback is authenticated by the application boundary and supplies no tenant ID.
-- The function derives organization_id from the canonical event and prevents
-- terminal states from being overwritten by late/duplicate callbacks.
create or replace function public.record_workflow_execution_callback(
  p_event_id uuid,
  p_execution_id text,
  p_workflow_name text,
  p_status text,
  p_started_at timestamptz default null,
  p_finished_at timestamptz default null,
  p_error_code text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
  v_run public.workflow_executions%rowtype;
  v_error_code text := case
    when p_error_code ~ '^[a-z][a-z0-9_]{0,63}$' then p_error_code
    else null
  end;
begin
  if p_event_id is null
    or p_execution_id is null
    or char_length(trim(p_execution_id)) not between 1 and 255
    or p_workflow_name is null
    or char_length(trim(p_workflow_name)) not between 1 and 160
    or p_status is null
    or p_status not in ('running', 'succeeded', 'failed')
  then
    raise exception 'invalid workflow callback arguments'
      using errcode = '22023';
  end if;

  if (p_status = 'running' and p_finished_at is not null)
    or (p_status in ('succeeded', 'failed') and p_finished_at is null)
    or (p_started_at is not null and p_finished_at is not null
      and p_started_at > p_finished_at)
  then
    raise exception 'invalid workflow callback timestamps'
      using errcode = '22023';
  end if;

  select e.organization_id
    into v_organization_id
  from public.integration_events as e
  where e.id = p_event_id;

  if v_organization_id is null then
    return 'event_not_found';
  end if;

  select *
    into v_run
  from public.workflow_executions as w
  where w.organization_id = v_organization_id
    and w.event_id = p_event_id
  for update;

  if not found then
    begin
      insert into public.workflow_executions (
        organization_id, event_id, workflow_name, n8n_execution_id,
        status, accepted_at, started_at, finished_at, last_callback_at, error_code
      ) values (
        v_organization_id, p_event_id, p_workflow_name, p_execution_id,
        p_status, now(), coalesce(p_started_at, now()), p_finished_at,
        now(), case when p_status = 'failed' then v_error_code else null end
      );
      return 'recorded';
    exception when unique_violation then
      select *
        into v_run
      from public.workflow_executions as w
      where w.organization_id = v_organization_id
        and w.event_id = p_event_id
      for update;
      if not found then
        return 'execution_id_conflict';
      end if;
    end;
  end if;

  if v_run.workflow_name <> p_workflow_name
    or (v_run.n8n_execution_id is not null and v_run.n8n_execution_id <> p_execution_id)
  then
    return 'execution_conflict';
  end if;

  if v_run.status in ('succeeded', 'failed', 'timed_out') then
    if v_run.status = p_status and v_run.n8n_execution_id = p_execution_id then
      return 'duplicate';
    end if;
    return 'terminal_state_conflict';
  end if;

  update public.workflow_executions
  set n8n_execution_id = p_execution_id,
      status = p_status,
      started_at = coalesce(started_at, p_started_at, now()),
      finished_at = p_finished_at,
      last_callback_at = now(),
      error_code = case when p_status = 'failed' then v_error_code else null end
  where id = v_run.id;

  return 'recorded';
exception
  when unique_violation then
    return 'execution_id_conflict';
end;
$$;

alter function public.record_workflow_execution_callback(uuid, text, text, text, timestamptz, timestamptz, text)
  owner to postgres;
revoke all on function public.record_workflow_execution_callback(uuid, text, text, text, timestamptz, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.record_workflow_execution_callback(uuid, text, text, text, timestamptz, timestamptz, text)
  to service_role;

create or replace function public.reconcile_stale_workflow_executions(
  p_timeout_minutes integer default 15
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_timeout_minutes integer := greatest(1, least(coalesce(p_timeout_minutes, 15), 1440));
begin
  update public.workflow_executions
  set status = 'timed_out',
      finished_at = now(),
      last_callback_at = coalesce(last_callback_at, now()),
      error_code = 'workflow_callback_timeout',
      updated_at = now()
  where status in ('accepted', 'running')
    and coalesce(started_at, accepted_at) < now() - make_interval(mins => v_timeout_minutes);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

alter function public.reconcile_stale_workflow_executions(integer) owner to postgres;
revoke all on function public.reconcile_stale_workflow_executions(integer)
  from public, anon, authenticated;
grant execute on function public.reconcile_stale_workflow_executions(integer)
  to service_role;

comment on table public.workflow_executions is
  'Tracks n8n workflow execution outcomes separately from event receipt and outbox delivery. One logical workflow per event in the initial implementation.';
