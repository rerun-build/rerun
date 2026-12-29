-- One share link for several coworkers (RER-1885). The row of `agent_shares` still carries the first one,
-- so every link made before works as it did; the others sit here, each with its own frozen archive.
create table if not exists public.agent_share_teammates (
    share_id uuid not null references public.agent_shares(id) on delete cascade,
    -- Its place in the link, from 2: the first coworker is the row of `agent_shares`.
    position smallint not null check (position >= 2),
    -- Null once the coworker is deleted: the link outlives it, as in `agent_shares`.
    source_agent_id uuid references public.agents(id) on delete set null,
    source_agent_name text not null,
    -- The handle the others call it by, rewritten to the one its copy gets where the link is opened.
    source_handle text not null,
    preview jsonb not null,
    archive_path text not null,
    archive_bytes bigint not null,
    engine_commit text,
    primary key (share_id, position)
);

create index if not exists agent_share_teammates_source_agent_idx on public.agent_share_teammates (source_agent_id);

-- The same handle for the first coworker. Null on a link that carries it alone: nobody calls it there.
alter table public.agent_shares add column if not exists source_handle text;

comment on column public.agent_share_teammates.source_handle is 'Never part of the public card: the handle is how the sender''s workspace names its coworker.';

-- Service role only, as `agent_shares`: a preview or a path read here would go around the token.
alter table public.agent_share_teammates enable row level security;
revoke all on table public.agent_share_teammates from anon, authenticated;
grant all on table public.agent_share_teammates to service_role;

drop policy if exists two_step_required on public.agent_share_teammates;
create policy two_step_required on public.agent_share_teammates as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
