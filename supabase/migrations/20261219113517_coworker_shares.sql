-- A coworker's public page (`/c/<slug>`): its cards, as a story anyone with the link watches. One link
-- per coworker. The slug is taken when its owner first opens the share sheet, so the cards already
-- carry the address they will have; `published_at` is null until a member makes the page public.
-- `stats` freezes the numbers the page shows when it is published (numbers only, never a
-- conversation). `referral_code` is the publisher's Refer a friend code, the month the page offers.
-- Taking the page down deletes the row: its address answers no longer, and a new share gets a new one.
create table if not exists public.coworker_shares (
    slug text primary key,
    workspace_id bigint not null references public.workspaces(id) on delete cascade,
    agent_id uuid not null unique references public.agents(id) on delete cascade,
    created_by uuid references public.users(id) on delete set null,
    published_at timestamptz,
    stats jsonb,
    referral_code text,
    created_at timestamptz not null default now()
);

create index if not exists coworker_shares_workspace_id_idx on public.coworker_shares (workspace_id);

-- Written and read by the hub alone, with the service role.
alter table public.coworker_shares enable row level security;
revoke all on table public.coworker_shares from anon, authenticated;
grant select, insert, update, delete on table public.coworker_shares to service_role;

create policy two_step_required on public.coworker_shares as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
