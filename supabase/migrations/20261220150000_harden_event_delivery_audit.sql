-- Harden the delivery audit trail as append-only.
-- The lifecycle trigger writes through a SECURITY DEFINER function owned by postgres;
-- application roles do not need direct write privileges on the audit table.

-- Preserve audit history if a parent record is removed. Cascading deletes would
-- otherwise silently erase the evidence this table is intended to retain.
alter table public.event_delivery_audit
  drop constraint event_delivery_audit_organization_id_fkey,
  drop constraint event_delivery_audit_outbox_id_fkey,
  drop constraint event_delivery_audit_organization_id_event_id_fkey;

alter table public.event_delivery_audit
  add constraint event_delivery_audit_organization_id_fkey
    foreign key (organization_id)
    references public.organizations(id)
    on delete restrict,
  add constraint event_delivery_audit_outbox_id_fkey
    foreign key (outbox_id)
    references public.event_outbox(id)
    on delete restrict,
  add constraint event_delivery_audit_organization_id_event_id_fkey
    foreign key (organization_id, event_id)
    references public.integration_events(organization_id, id)
    on delete restrict;

-- The trigger function executes with its owner's privileges. Keep ownership
-- with postgres so it can append audit rows without granting service_role writes.
alter function public.record_event_delivery_audit() owner to postgres;

revoke all on table public.event_delivery_audit from anon, authenticated, service_role;
grant select on table public.event_delivery_audit to authenticated, service_role;

-- Defense in depth: reject row mutations and table truncation, even if a future
-- grant is accidentally added to an application role.
create or replace function public.prevent_event_delivery_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'event_delivery_audit is append-only'
    using errcode = '55000';
end;
$$;

alter function public.prevent_event_delivery_audit_mutation() owner to postgres;
revoke all on function public.prevent_event_delivery_audit_mutation()
  from public, anon, authenticated, service_role;

create trigger event_delivery_audit_reject_row_mutation
before update or delete on public.event_delivery_audit
for each row
execute function public.prevent_event_delivery_audit_mutation();

create trigger event_delivery_audit_reject_truncate
before truncate on public.event_delivery_audit
for each statement
execute function public.prevent_event_delivery_audit_mutation();
