-- Whether PostHog records the screen of a workspace's sessions (RER-1721). Its admins turn it off on the
-- Privacy page; its events, pageviews and errors go out either way. An organization that turned it off
-- for one of its workspaces (`organization_settings.replays`) keeps the last word.
alter table public.workspaces add column if not exists session_replays boolean not null default true;

-- The session reads it, so the tab stops recording as soon as an admin turns it off.
grant select (session_replays) on table public.workspaces to authenticated;
