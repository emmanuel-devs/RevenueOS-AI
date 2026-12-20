-- RevenueOS AI: immutable outbox delivery audit trail.
-- Every queued, claimed, retried, delivered or dead-letter transition is recorded
-- in the same database transaction as the outbox mutation.

create table public.event_delivery_audit (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_id uuid not null,
  outbox_id uuid not null references public.event_outbox(id) on delete cascade,
  action text not null
    check (action in ('queued', 'claimed', 'retry_scheduled', 'delivered', 'dead_lettered')),
  outbox_status text not null
    check (outbox_status in ('pending', 'processing', 'delivered', 'dead_letter')),
  attempt_count integer not null check (attempt_count >= 0),
  error_code text,
  occurred_at timestamptz not null default now(),
  foreign key (organization_id, event_id)
    references public.integration_events(organization_id, id)
    on delete cascade
);

create index event_delivery_audit_org_time_idx
  on public.event_delivery_audit(organization_id, occurred_at desc);
create index event_delivery_audit_outbox_time_idx
  on public.event_delivery_audit(outbox_id, occurred_at desc);

alter table public.event_delivery_audit enable row level security;

create policy "organization admins can read event delivery audit"
on public.event_delivery_audit for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']));

revoke all on public.event_delivery_audit from anon, authenticated;
grant select on public.event_delivery_audit to authenticated;
grant all on public.event_delivery_audit to service_role;

create or replace function public.record_event_delivery_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'queued';
  elsif new.status = 'processing' then
    -- Also records an expired-lease reclaim where status remains processing
    -- but attempt_count increases.
    v_action := 'claimed';
  elsif new.status = 'pending' and old.status = 'processing' then
    v_action := 'retry_scheduled';
  elsif new.status = 'delivered' and old.status is distinct from new.status then
    v_action := 'delivered';
  elsif new.status = 'dead_letter' and old.status is distinct from new.status then
    v_action := 'dead_lettered';
  else
    return new;
  end if;

  insert into public.event_delivery_audit (
    organization_id,
    event_id,
    outbox_id,
    action,
    outbox_status,
    attempt_count,
    error_code
  ) values (
    new.organization_id,
    new.event_id,
    new.id,
    v_action,
    new.status,
    new.attempt_count,
    new.last_error_code
  );

  return new;
end;
$$;

revoke all on function public.record_event_delivery_audit() from public, anon, authenticated;

create trigger event_outbox_record_delivery_audit
after insert or update of status, attempt_count, last_error_code
on public.event_outbox
for each row
execute function public.record_event_delivery_audit();
