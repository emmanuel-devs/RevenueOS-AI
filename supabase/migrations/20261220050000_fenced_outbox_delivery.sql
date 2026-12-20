-- RevenueOS AI: fenced outbox leases and bounded delivery lifecycle.
-- Only trusted server-side service operations may claim or settle deliveries.

alter table public.event_outbox
  add column lock_token uuid;

-- Recover any rows left in processing by a pre-lease implementation.
update public.event_outbox
set lock_token = gen_random_uuid(),
    locked_at = coalesce(locked_at, now())
where status = 'processing';

alter table public.event_outbox
  add constraint event_outbox_processing_lock_check
  check (
    (status = 'processing' and lock_token is not null and locked_at is not null)
    or
    (status <> 'processing' and lock_token is null and locked_at is null)
  );

create or replace function public.claim_event_outbox(
  p_limit integer default 20,
  p_lease_seconds integer default 300
)
returns table (
  outbox_id uuid,
  lease_token uuid,
  organization_id uuid,
  event_id uuid,
  attempt_count integer,
  event_type text,
  event_version integer,
  source_system text,
  source_event_id text,
  idempotency_key text,
  correlation_id uuid,
  occurred_at timestamptz,
  event_payload jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lease_seconds integer := greatest(30, least(coalesce(p_lease_seconds, 300), 3600));
begin
  -- Exhausted deliveries become terminal when their pending time or lease expires.
  update public.event_outbox as o
  set status = 'dead_letter',
      locked_at = null,
      lock_token = null,
      last_error_code = 'max_attempts_exceeded',
      updated_at = now()
  where o.attempt_count >= 5
    and (
      (o.status = 'pending' and o.available_at <= now())
      or
      (o.status = 'processing' and
        (o.locked_at is null or o.locked_at < now() - make_interval(secs => v_lease_seconds)))
    );

  return query
  with candidates as (
    select o.id
    from public.event_outbox as o
    where
      (o.status = 'pending' and o.available_at <= now())
      or
      (o.status = 'processing' and
        (o.locked_at is null or o.locked_at < now() - make_interval(secs => v_lease_seconds)))
    order by o.available_at asc, o.created_at asc
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 20), 100))
  ),
  claimed as (
    update public.event_outbox as o
    set status = 'processing',
        attempt_count = o.attempt_count + 1,
        locked_at = now(),
        lock_token = gen_random_uuid(),
        last_error_code = null,
        updated_at = now()
    from candidates as c
    where o.id = c.id
    returning o.id, o.lock_token, o.organization_id, o.event_id, o.attempt_count
  )
  select
    c.id,
    c.lock_token,
    c.organization_id,
    e.id,
    c.attempt_count,
    e.event_type,
    e.event_version,
    e.source_system,
    e.source_event_id,
    e.idempotency_key,
    e.correlation_id,
    e.occurred_at,
    e.payload
  from claimed as c
  join public.integration_events as e
    on e.organization_id = c.organization_id
   and e.id = c.event_id;
end;
$$;

create or replace function public.complete_event_outbox(
  p_outbox_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.event_outbox as o
  set status = 'delivered',
      delivered_at = now(),
      locked_at = null,
      lock_token = null,
      last_error_code = null,
      updated_at = now()
  where o.id = p_outbox_id
    and o.status = 'processing'
    and o.lock_token = p_lease_token;

  return found;
end;
$$;

create or replace function public.fail_event_outbox(
  p_outbox_id uuid,
  p_lease_token uuid,
  p_error_code text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_error_code text := case
    when p_error_code ~ '^[a-z][a-z0-9_]{0,63}$' then p_error_code
    else 'dispatch_failed'
  end;
begin
  update public.event_outbox as o
  set status = case when o.attempt_count >= 5 then 'dead_letter' else 'pending' end,
      available_at = case
        when o.attempt_count >= 5 then o.available_at
        else now() + make_interval(secs =>
          least(
            3600::double precision,
            30 * power(2::double precision, greatest(o.attempt_count - 1, 0))
              + floor(random() * 10)
          )
        )
      end,
      locked_at = null,
      lock_token = null,
      last_error_code = v_error_code,
      updated_at = now()
  where o.id = p_outbox_id
    and o.status = 'processing'
    and o.lock_token = p_lease_token
  returning o.status into v_status;

  return coalesce(v_status, 'lease_lost');
end;
$$;

revoke all on function public.claim_event_outbox(integer, integer) from public, anon, authenticated;
revoke all on function public.complete_event_outbox(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fail_event_outbox(uuid, uuid, text) from public, anon, authenticated;

grant execute on function public.claim_event_outbox(integer, integer) to service_role;
grant execute on function public.complete_event_outbox(uuid, uuid) to service_role;
grant execute on function public.fail_event_outbox(uuid, uuid, text) to service_role;
