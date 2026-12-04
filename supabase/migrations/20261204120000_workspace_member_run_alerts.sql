-- The alerts a member set for themselves in one workspace (Notifications, Alerts): failed runs that add
-- up, a routine that keeps failing, an approval left waiting. Written by the hub alone, with the
-- service role, after it checked the caller is that member (apps/ui/lib/notifications/run-alerts.ts).
alter table public.workspace_members add column if not exists run_alerts jsonb not null default '[]'::jsonb;

alter table public.workspace_members drop constraint if exists workspace_members_run_alerts_is_array;
alter table public.workspace_members add constraint workspace_members_run_alerts_is_array check (jsonb_typeof(run_alerts) = 'array');
