-- An app the provider bills Rerun for by connection stays in the catalogue but only connects where the
-- team turned it on (RER-2015). Off by default, and never written by the seed: a self-hosted install
-- connects with its own client and is never held back.
alter table public.services
    add column if not exists team_activation boolean not null default false;

create table if not exists public.service_activations (
    service_slug text not null references public.services (slug) on update cascade on delete cascade,
    workspace_id integer not null references public.workspaces (id) on delete cascade,
    activated_at timestamptz not null default now(),
    primary key (service_slug, workspace_id)
);

create index if not exists service_activations_workspace_idx on public.service_activations (workspace_id);

alter table public.service_activations enable row level security;
revoke all on table public.service_activations from anon, authenticated;
grant select, insert, update, delete on table public.service_activations to service_role;

create policy two_step_required on public.service_activations as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
