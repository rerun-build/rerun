-- An organization's own copy of a template of Rerun's library (RER-2021): its files and its texts are its
-- own from then on. No foreign key: the copy outlives the template it came from, and keeps saying whose
-- words it carries.
alter table public.templates add column if not exists origin_template_id uuid;

create unique index if not exists templates_organization_origin_idx on public.templates (organization_id, origin_template_id)
    where organization_id is not null and origin_template_id is not null;

-- A template on its way to a client, installed in the background, or one that could not be: the row goes
-- once its coworkers are there, since `agents.template_id` then says so.
create table if not exists public.organization_template_installs (
    template_id uuid not null references public.templates (id) on delete cascade,
    workspace_id bigint not null references public.workspaces (id) on delete cascade,
    organization_id uuid not null references public.organizations (id) on delete cascade,
    -- The request it belongs to: a task left over from an older one finds nothing to do.
    run_id uuid not null,
    status text not null check (status in ('waiting', 'failed')),
    reason text,
    -- Null while it waits its turn in the queue.
    started_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (template_id, workspace_id)
);

create index if not exists organization_template_installs_organization_idx on public.organization_template_installs (organization_id);
create index if not exists organization_template_installs_workspace_idx on public.organization_template_installs (workspace_id);

alter table public.organization_template_installs enable row level security;
revoke all on public.organization_template_installs from anon, authenticated;
grant all on public.organization_template_installs to service_role;

drop policy if exists two_step_required on public.organization_template_installs;
create policy two_step_required on public.organization_template_installs as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
