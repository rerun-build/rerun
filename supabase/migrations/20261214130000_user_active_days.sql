-- The days someone had the web app open on a workspace: one row per person, workspace and day,
-- written by the presence heartbeat the first time that day. `user_presence` only keeps the last
-- moment, which cannot tell "came back three days out of four" from "came back once, today". The
-- mobile app has its own days in `app_build_days`.
create table if not exists public.user_active_days (
    user_id uuid not null references public.users(id) on delete cascade,
    workspace_id integer not null references public.workspaces(id) on delete cascade,
    day date not null,
    primary key (user_id, workspace_id, day)
);

create index if not exists user_active_days_workspace_idx on public.user_active_days (workspace_id, day);

-- Delivery bookkeeping, like user_presence: written and read by the hub alone.
alter table public.user_active_days enable row level security;
revoke all on table public.user_active_days from anon, authenticated;
grant select, insert, update, delete on table public.user_active_days to service_role;

create policy two_step_required on public.user_active_days as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
