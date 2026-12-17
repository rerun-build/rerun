-- The roles an organization writes in its console (RER-1349). Each one is pushed into the workspaces it
-- reaches as a `workspace_roles` row of kind `organization`, which the workspace cannot edit. Read and
-- written by the service role alone: the console and the organization API go through the hub.

create table if not exists public.organization_role_templates (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    name text not null check (nullif(btrim(name), '') is not null and char_length(name) <= 40),
    permissions text[] not null default '{}',
    -- `all`: every workspace of the organization; `chosen`: only `workspace_ids`.
    reach text not null default 'all' check (reach in ('all', 'chosen')),
    workspace_ids bigint[] not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists organization_role_templates_organization_idx on public.organization_role_templates (organization_id);

alter table public.organization_role_templates enable row level security;
revoke all on public.organization_role_templates from anon, authenticated;
grant all on public.organization_role_templates to service_role;

drop policy if exists two_step_required on public.organization_role_templates;
create policy two_step_required on public.organization_role_templates as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- One pushed row per workspace and template, written again on every change of the template. Deleting a
-- template takes its rows with it, once their members hold another role.
do $$ begin
    alter table public.workspace_roles add constraint workspace_roles_template_fkey foreign key (template_id) references public.organization_role_templates (id) on delete cascade;
exception when duplicate_object then null;
end $$;

do $$ begin
    alter table public.workspace_roles add constraint workspace_roles_workspace_template_key unique (workspace_id, template_id);
exception when duplicate_object or duplicate_table then null;
end $$;
