-- RevenueOS AI: authorized, auditable dead-letter replay.
-- Replay is a privileged server-side operation; clients never mutate outbox rows.

alter table public.event_outbox
  add column replay_count integer not null default 0
    check (replay_count >= 0);

alter table public.event_delivery_audit
  drop constraint event_delivery_audit_action_check,
  add constraint event_delivery_audit_action_check
    check (action in (
      'queued',
      'claimed',
      'retry_scheduled',
      'delivered',
      'dead_lettered',
      'replay_requested'
    )),
  add column replay_count integer not null default 0
    check (replay_count >= 0),
  add column actor_user_id uuid;

create or replace function public.record_event_delivery_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
  v_actor_user_id uuid;
begin
  if tg_op = 'INSERT' then
    v_action := 'queued';
  elsif new.status = 'processing' then
    v_action := 'claimed';
  elsif new.status = 'pending' and old.status = 'processing' then
    v_action := 'retry_scheduled';
  elsif new.status = 'pending' and old.status = 'dead_letter' then
    v_action := 'replay_requested';
    v_actor_user_id := nullif(
      current_setting('app.event_replay_actor_id', true),
      ''
    )::uuid;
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
    error_code,
    replay_count,
    actor_user_id
  ) values (
    new.organization_id,
    new.event_id,
    new.id,
    v_action,
    new.status,
    new.attempt_count,
    new.last_error_code,
    new.replay_count,
    v_actor_user_id
  );

  return new;
end;
$$;

alter function public.record_event_delivery_audit() owner to postgres;
revoke all on function public.record_event_delivery_audit()
  from public, anon, authenticated, service_role;

create or replace function public.replay_dead_letter_event(
  p_organization_id uuid,
  p_outbox_id uuid,
  p_actor_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_organization_id is null or p_outbox_id is null or p_actor_user_id is null then
    raise exception 'replay arguments are required'
      using errcode = '22023';
  end if;

  -- Defense in depth: verify the supplied actor is actually an owner/admin
  -- of this organization even though this RPC is service_role-only.
  if not exists (
    select 1
    from public.memberships as membership
    where membership.organization_id = p_organization_id
      and membership.user_id = p_actor_user_id
      and membership.role in ('owner', 'admin')
  ) then
    raise exception 'actor is not authorized to replay events'
      using errcode = '42501';
  end if;

  -- This transaction-local value lets the immutable audit trigger attribute replay.
  perform set_config('app.event_replay_actor_id', p_actor_user_id::text, true);

  update public.event_outbox as o
  set status = 'pending',
      attempt_count = 0,
      available_at = now(),
      locked_at = null,
      lock_token = null,
      delivered_at = null,
      last_error_code = null,
      replay_count = o.replay_count + 1,
      updated_at = now()
  where o.id = p_outbox_id
    and o.organization_id = p_organization_id
    and o.status = 'dead_letter';

  return found;
end;
$$;

alter function public.replay_dead_letter_event(uuid, uuid, uuid) owner to postgres;
revoke all on function public.replay_dead_letter_event(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.replay_dead_letter_event(uuid, uuid, uuid)
  to service_role;

comment on function public.replay_dead_letter_event(uuid, uuid, uuid) is
  'Atomically requeues one dead-letter outbox row for an authenticated owner/admin request. Records actor and replay in immutable event_delivery_audit; service_role only.';
