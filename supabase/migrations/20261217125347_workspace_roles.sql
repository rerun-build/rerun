-- Roles made of permissions (RER-1349). A permission is the only thing the hub checks; a role is a name
-- over a set of them; every member holds exactly one role. The catalog of permissions and the lists of
-- the default roles live in @rerun/contracts (packages/contracts/src/permissions.ts): the lists below
-- are a copy that apps/ui/lib/auth/workspace-roles-seed.test.ts keeps equal.
--
-- Safe to push before the code that reads it: today's admin becomes Admin, today's member becomes
-- Member, and the functions of the policies give each of them exactly what they had. `role` stays,
-- written from `role_id` and the other way round, for the code and the APIs that still read it.

create table if not exists public.workspace_roles (
    id uuid primary key default gen_random_uuid(),
    workspace_id bigint not null references public.workspaces (id) on delete cascade,
    -- `admin` holds every permission, present and future, and stores none; `default` is one of the roles
    -- the app names (`default_key`); `custom` is written by the workspace; `organization` by its organization.
    kind text not null check (kind in ('admin', 'default', 'custom', 'organization')),
    default_key text check (default_key in ('manager', 'member', 'viewer', 'billing')),
    name text,
    permissions text[] not null default '{}',
    -- The organization's role it was pushed from (organization_role_templates, later).
    template_id uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (id, workspace_id),
    check ((kind = 'default') = (default_key is not null)),
    check (kind in ('admin', 'default') or nullif(btrim(name), '') is not null)
);

create unique index if not exists workspace_roles_one_admin_idx on public.workspace_roles (workspace_id) where kind = 'admin';
create unique index if not exists workspace_roles_default_key_idx on public.workspace_roles (workspace_id, default_key) where default_key is not null;

alter table public.workspace_roles enable row level security;
revoke all on public.workspace_roles from anon, authenticated;
grant select on public.workspace_roles to authenticated;
grant all on public.workspace_roles to service_role;

drop policy if exists workspace_roles_select_members on public.workspace_roles;
create policy workspace_roles_select_members on public.workspace_roles for select to authenticated
    using (workspace_id in (select public.current_workspace_ids()));

create policy two_step_required on public.workspace_roles as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- Realtime needs the whole old row to filter a DELETE by workspace_id.
alter table public.workspace_roles replica identity full;
do $$ begin
    alter publication supabase_realtime add table public.workspace_roles;
exception when duplicate_object then null;
end $$;

-- The five roles every workspace starts with. Re-runnable: a role already there is left as it is.
create or replace function public.seed_workspace_roles(p_workspace_id bigint)
returns void
language sql
security definer
set search_path to 'public'
as $$
    insert into public.workspace_roles (workspace_id, kind)
    values (p_workspace_id, 'admin')
    on conflict (workspace_id) where kind = 'admin' do nothing;

    insert into public.workspace_roles (workspace_id, kind, default_key, permissions)
    select p_workspace_id, 'default', seed.key, seed.permissions
    from (values
        ('manager', array['coworkers.use', 'coworkers.create', 'coworkers.edit', 'coworkers.delete', 'coworkers.share', 'boxes.delete', 'apps.connect', 'conversations.answer', 'chiefOfStaff.use', 'boxes.seeAll', 'boxes.create', 'boxes.manageAll', 'boxes.access', 'brain.read', 'brain.edit', 'brain.approve', 'apps.manageShared', 'publishing.workspace', 'publishing.public', 'computers.use', 'computers.manage', 'members.invite', 'workspace.usage', 'workspace.audit']::text[]),
        ('member', array['coworkers.use', 'coworkers.create', 'coworkers.edit', 'coworkers.delete', 'coworkers.share', 'boxes.delete', 'apps.connect', 'conversations.answer', 'chiefOfStaff.use', 'boxes.create', 'brain.read', 'brain.edit', 'brain.approve', 'publishing.workspace', 'computers.use', 'workspace.usage']::text[]),
        ('viewer', array['brain.read', 'workspace.usage']::text[]),
        ('billing', array['workspace.usage', 'workspace.billing']::text[])
    ) as seed (key, permissions)
    on conflict (workspace_id, default_key) where default_key is not null do nothing;
$$;

revoke all on function public.seed_workspace_roles(bigint) from public, anon, authenticated;
grant execute on function public.seed_workspace_roles(bigint) to service_role;

create or replace function public.seed_workspace_roles_on_insert()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
    perform public.seed_workspace_roles(new.id);
    return null;
end
$$;

create or replace trigger seed_workspace_roles_on_insert
    after insert on public.workspaces
    for each row execute function public.seed_workspace_roles_on_insert();

select public.seed_workspace_roles(id) from public.workspaces;

-- The role a legacy value stands for: `admin` is the Admin role, anything else the default Member.
create or replace function public.workspace_role_for_legacy(p_workspace_id bigint, p_role public.workspace_role)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
    found uuid;
begin
    select id into found from public.workspace_roles
    where workspace_id = p_workspace_id and (case when p_role = 'admin' then kind = 'admin' else default_key = 'member' end);
    if found is null then
        perform public.seed_workspace_roles(p_workspace_id);
        select id into found from public.workspace_roles
        where workspace_id = p_workspace_id and (case when p_role = 'admin' then kind = 'admin' else default_key = 'member' end);
    end if;
    return found;
end
$$;

revoke all on function public.workspace_role_for_legacy(bigint, public.workspace_role) from public, anon, authenticated;
grant execute on function public.workspace_role_for_legacy(bigint, public.workspace_role) to service_role;

alter table public.workspace_members add column if not exists role_id uuid;
alter table public.workspace_invitations add column if not exists role_id uuid;

update public.workspace_members set role_id = public.workspace_role_for_legacy(workspace_id, role) where role_id is null;
update public.workspace_invitations set role_id = public.workspace_role_for_legacy(workspace_id, role) where role_id is null;

-- Left nullable while code still writes a row with `role` alone: the mirror below always fills it, and
-- the column becomes `not null` once every write names the role (RER-1349, last step).

-- Checked at the end of the statement, so deleting a workspace takes its members and its roles together.
do $$ begin
    alter table public.workspace_members add constraint workspace_members_role_fkey foreign key (role_id, workspace_id) references public.workspace_roles (id, workspace_id);
exception when duplicate_object then null;
end $$;
do $$ begin
    alter table public.workspace_invitations add constraint workspace_invitations_role_fkey foreign key (role_id, workspace_id) references public.workspace_roles (id, workspace_id);
exception when duplicate_object then null;
end $$;

create index if not exists workspace_members_role_idx on public.workspace_members (role_id);
create index if not exists workspace_invitations_role_idx on public.workspace_invitations (role_id);

-- `role` and `role_id` say the same thing: whichever a write sets, the other follows. A row written
-- with neither takes `role`'s default.
create or replace function public.workspace_role_mirror()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
    if tg_op = 'INSERT' then
        if new.role_id is null then
            new.role_id := public.workspace_role_for_legacy(new.workspace_id, new.role);
        else
            new.role := (select case when kind = 'admin' then 'admin' else 'member' end from public.workspace_roles where id = new.role_id)::public.workspace_role;
        end if;
    elsif new.role_id is distinct from old.role_id then
        new.role := (select case when kind = 'admin' then 'admin' else 'member' end from public.workspace_roles where id = new.role_id)::public.workspace_role;
    elsif new.role is distinct from old.role then
        new.role_id := public.workspace_role_for_legacy(new.workspace_id, new.role);
    end if;
    return new;
end
$$;

create or replace trigger workspace_members_role_mirror
    before insert or update of role, role_id on public.workspace_members
    for each row execute function public.workspace_role_mirror();

create or replace trigger workspace_invitations_role_mirror
    before insert or update of role, role_id on public.workspace_invitations
    for each row execute function public.workspace_role_mirror();

-- Whether the caller's role in a workspace holds a permission. The organization's switches stay with
-- the hub, as before roles.
create or replace function public.has_workspace_permission(p_workspace_id bigint, p_permission text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
    select exists (
        select 1 from public.workspace_members wm
        join public.workspace_roles r on r.id = wm.role_id
        where wm.workspace_id = p_workspace_id and wm.user_id = (select auth.uid())
          and (r.kind = 'admin' or p_permission = any (r.permissions))
          and (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    )
$$;

revoke all on function public.has_workspace_permission(bigint, text) from public, anon;
grant execute on function public.has_workspace_permission(bigint, text) to authenticated, service_role;

-- The workspaces where the caller decides who reaches a Box: Admin, and any role with `boxes.access`.
-- Only the select policy of space_members reads it.
create or replace function public.current_admin_workspace_ids()
returns setof bigint
language sql
stable
security definer
set search_path to 'public'
as $$
    select wm.workspace_id from public.workspace_members wm
    join public.workspace_roles r on r.id = wm.role_id
    where wm.user_id = (select auth.uid())
      and (r.kind = 'admin' or 'boxes.access' = any (r.permissions))
      and (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
$$;

-- A role that sees or manages every Box sees all of them, as an admin did.
create or replace function public.visible_space_ids()
returns setof uuid
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
    if coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') = 'true' and coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
        return;
    end if;
    return query
    select s.id
    from public.spaces s
    join public.workspace_members wm on wm.workspace_id = s.workspace_id and wm.user_id = auth.uid()
    join public.workspace_roles r on r.id = wm.role_id
    where r.kind = 'admin' or r.permissions && array['boxes.seeAll', 'boxes.manageAll']
       or exists (select 1 from public.space_members m where m.space_id = s.id and m.user_id = auth.uid())
       or (wm.box_scope = 'all' and s.visibility = 'workspace');
end
$$;

-- Every Box with `boxes.manageAll`; a Box the caller is named `manage` on only with a role that may
-- configure coworkers: a Viewer named `manage` writes nothing.
create or replace function public.manageable_space_ids()
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $$
    select s.id from public.spaces s
    join public.workspace_members wm on wm.workspace_id = s.workspace_id and wm.user_id = (select auth.uid())
    join public.workspace_roles r on r.id = wm.role_id
    where (r.kind = 'admin' or 'boxes.manageAll' = any (r.permissions))
      and (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    union
    select m.space_id from public.space_members m
    join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = m.user_id
    join public.workspace_roles r on r.id = wm.role_id
    where m.user_id = (select auth.uid()) and m.access = 'manage'
      and (r.kind = 'admin' or 'coworkers.edit' = any (r.permissions))
      and (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
$$;

create or replace function public.visible_agent_ids()
returns setof uuid
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
    if coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') = 'true' and coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
        return;
    end if;
    return query
    select a.id
    from public.workspace_members wm
    join public.workspace_roles r on r.id = wm.role_id
    join public.agents a on a.workspace_id = wm.workspace_id
    where wm.user_id = auth.uid() and (r.kind = 'admin' or r.permissions && array['boxes.seeAll', 'boxes.manageAll']) and a.space_id is not null
    union all
    select a.id
    from public.workspace_members wm
    join public.workspace_roles r on r.id = wm.role_id
    join public.agents a on a.workspace_id = wm.workspace_id
    join public.spaces s on s.id = a.space_id
    where wm.user_id = auth.uid() and not (r.kind = 'admin' or r.permissions && array['boxes.seeAll', 'boxes.manageAll'])
      and (
          (wm.box_scope = 'all' and s.visibility = 'workspace')
          or exists (select 1 from public.space_members m where m.space_id = s.id and m.user_id = wm.user_id)
      )
    union all
    select a.id
    from public.workspace_members wm
    join public.agents a on a.workspace_id = wm.workspace_id and a.kind = 'foreman'
    where wm.user_id = auth.uid();
end
$$;

-- Deleting a coworker is its own permission, inside a Box the caller manages.
drop policy if exists "Users can delete agents in their workspace" on public.agents;
create policy "Users can delete agents in their workspace" on public.agents for delete
    using (id in (select public.manageable_agent_ids()) and public.has_workspace_permission(workspace_id, 'coworkers.delete'));
