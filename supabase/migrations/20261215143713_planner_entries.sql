create type public.planner_kind as enum ('task', 'note', 'event');

create table public.planner_entries (
    id uuid primary key default gen_random_uuid(),
    workspace_id bigint not null references public.workspaces(id) on delete cascade,
    kind public.planner_kind not null,
    title text not null check (char_length(title) between 1 and 200 and title ~ '[^[:space:]]'),
    body text not null default '' check (char_length(body) <= 20000),
    day date check (day between date '0001-01-01' and date '9999-12-31'),
    done boolean not null default false,
    assignee_id uuid,
    updated_at timestamptz not null default now(),
    foreign key (assignee_id, workspace_id) references public.workspace_members(user_id, workspace_id)
        on delete set null (assignee_id),
    check (kind <> 'event' or day is not null),
    check (kind = 'task' or (not done and assignee_id is null))
);

create index planner_entries_workspace_idx on public.planner_entries (workspace_id, id);
create index planner_entries_assignee_idx on public.planner_entries (assignee_id, workspace_id) where assignee_id is not null;
create trigger planner_entries_updated_at before update on public.planner_entries
    for each row execute function public.handle_updated_at();

alter table public.planner_entries enable row level security;
revoke all on public.planner_entries from public, anon, authenticated;
grant select, delete, insert (workspace_id, kind, title, body, day, done, assignee_id),
    update (title, body, day, done, assignee_id) on public.planner_entries to authenticated;
grant all on public.planner_entries to service_role;

create policy planner_members on public.planner_entries for all to authenticated
    using (workspace_id in (select public.current_workspace_ids()))
    with check (workspace_id in (select public.current_workspace_ids()));

create policy two_step_required on public.planner_entries as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

alter publication supabase_realtime add table public.planner_entries;
