-- The domain a workspace outside any organization puts its coworkers' addresses on (RER-1647),
-- verified on Resend for sending and receiving, as an organization's `coworkers` domain is. Without
-- one, or until it is verified, its coworkers keep their address on the shared coworkers' domain.
create table if not exists public.workspace_email_domains (
    id uuid primary key default gen_random_uuid(),
    workspace_id bigint not null unique references public.workspaces(id) on delete cascade,
    -- Lowercase, in ASCII (punycode), without a trailing dot.
    domain text not null unique check (domain = lower(domain) and char_length(domain) between 3 and 253 and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
    resend_domain_id text not null unique,
    -- The DNS records Resend asks for, as it last listed them: [{ type, name, value, priority }].
    records jsonb not null default '[]'::jsonb,
    -- `verified` alone carries the addresses. An `error` failed its check, and they went back to the shared domain.
    status text not null default 'pending' check (status in ('pending', 'verified', 'error')),
    -- What the last check found wrong, as a code the app words.
    problem text,
    verified_at timestamptz,
    last_checked_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists workspace_email_domains_status_idx on public.workspace_email_domains (status, last_checked_at);

alter table public.workspace_email_domains enable row level security;
revoke all on table public.workspace_email_domains from anon, authenticated;
grant all on table public.workspace_email_domains to service_role;

drop policy if exists two_step_required on public.workspace_email_domains;
create policy two_step_required on public.workspace_email_domains as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
