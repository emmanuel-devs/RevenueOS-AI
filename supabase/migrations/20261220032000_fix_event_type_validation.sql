-- Correct the event type regex: PostgreSQL regex needs a single escaped dot.
-- This is a follow-up because the original migration has already been applied.
alter table public.integration_events
  drop constraint if exists integration_events_event_type_check;

alter table public.integration_events
  add constraint integration_events_event_type_check
  check (event_type ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$');
