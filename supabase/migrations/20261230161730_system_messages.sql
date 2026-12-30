-- The messages Rerun's team sends to chosen people (RER-2017): one row of `notifications` per person,
-- `event = 'system.message'`, with no coworker nor Box. A row with neither is read by the whole workspace,
-- and an answer to someone's request is theirs alone: only the person it names reads it.
alter policy notifications_select_workspace_members on public.notifications
    using (
        workspace_id in (select public.current_workspace_ids())
        and (agent_id is null or agent_id in (select public.visible_agent_ids()))
        and (space_id is null or space_id in (select public.visible_space_ids()))
        and (
            recipients ? (select auth.uid())::text
            or (
                event is distinct from 'system.message'
                and engine_agent_id is distinct from 'foreman'
                and (agent_id is null or agent_id not in (select a.id from public.agents a where a.kind = 'foreman'))
            )
        )
    );

-- The AI providers each workspace is connected to, read off its engine once a day by the model sweep:
-- only the engine knows them, and a message about one provider goes to the workspaces that use it.
create table if not exists public.workspace_ai_providers (
    workspace_id bigint primary key references public.workspaces(id) on delete cascade,
    providers text[] not null default '{}',
    read_at timestamptz not null default now()
);

-- Written and read by the hub alone, with the service role.
alter table public.workspace_ai_providers enable row level security;
revoke all on table public.workspace_ai_providers from anon, authenticated;
grant select, insert, update, delete on table public.workspace_ai_providers to service_role;

create policy two_step_required on public.workspace_ai_providers as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
