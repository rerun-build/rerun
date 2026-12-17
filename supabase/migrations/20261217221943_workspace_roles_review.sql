-- Roles made of permissions, after the review of RER-1349.
--
-- A write from the browser asks two things, as the hub does: the Box reached at `manage`
-- (manageable_space_ids(), the Box alone again) and the role holding the permission of the gesture
-- (permitted_workspace_ids()). A Viewer named `manage` still writes nothing; a role that may arrange a
-- Box but not configure its coworkers now moves it.
--
-- permitted_workspace_ids() is read once per statement, where has_workspace_permission() in a policy
-- ran again for every row it checked.

create or replace function public.permitted_workspace_ids(p_permission text)
returns setof bigint
language sql
stable
security definer
set search_path to 'public'
as $$
    select wm.workspace_id from public.workspace_members wm
    join public.workspace_roles r on r.id = wm.role_id
    where wm.user_id = (select auth.uid())
      and (r.kind = 'admin' or p_permission = any (r.permissions))
      and (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
$$;

revoke all on function public.permitted_workspace_ids(text) from public, anon;
grant execute on function public.permitted_workspace_ids(text) to authenticated, service_role;

-- Every Box with `boxes.manageAll`, and the Boxes the caller is named `manage` on. What may be done
-- there is the role's to say, in each policy.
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
    where m.user_id = (select auth.uid()) and m.access = 'manage'
      and (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
$$;

alter policy spaces_update_own_workspace on public.spaces
    using (id in (select public.manageable_space_ids()) and workspace_id in (select public.permitted_workspace_ids('boxes.delete')))
    with check (workspace_id in (select public.current_workspace_ids()));

alter policy spaces_delete_own_workspace on public.spaces
    using (id in (select public.manageable_space_ids()) and workspace_id in (select public.permitted_workspace_ids('boxes.delete')));

alter policy "Users can insert agents in their workspace" on public.agents
    with check (
        workspace_id in (select public.current_workspace_ids())
        and space_id in (select public.manageable_space_ids())
        and workspace_id in (select public.permitted_workspace_ids('coworkers.create'))
    );

alter policy "Users can update agents in their workspace" on public.agents
    using (id in (select public.manageable_agent_ids()) and workspace_id in (select public.permitted_workspace_ids('coworkers.edit')))
    with check (space_id in (select public.manageable_space_ids()));

alter policy "Users can delete agents in their workspace" on public.agents
    using (id in (select public.manageable_agent_ids()) and workspace_id in (select public.permitted_workspace_ids('coworkers.delete')));

alter policy "own rows or admin" on public.space_members
    using (user_id = (select auth.uid()) or workspace_id in (select public.permitted_workspace_ids('boxes.access')));

-- A role of the workspace goes away in one step: its members and its invitations take the replacement,
-- then it is deleted. Answers the members moved, for the hub to tell the audit log and the webhooks.
-- With nobody left holding it, no replacement is needed: the invitations already answered or revoked
-- that still name it fall back on the Member role.
create or replace function public.delete_workspace_role(p_workspace_id bigint, p_role_id uuid, p_replacement_id uuid default null)
returns setof uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
    fallback uuid := coalesce(p_replacement_id, (select id from public.workspace_roles where workspace_id = p_workspace_id and default_key = 'member'));
begin
    if p_replacement_id is not null and (p_replacement_id = p_role_id or not exists (select 1 from public.workspace_roles where id = p_replacement_id and workspace_id = p_workspace_id)) then
        raise exception 'role % is not a replacement in workspace %', p_replacement_id, p_workspace_id;
    end if;
    update public.workspace_invitations set role_id = fallback where workspace_id = p_workspace_id and role_id = p_role_id;
    if p_replacement_id is not null then
        return query update public.workspace_members set role_id = p_replacement_id where workspace_id = p_workspace_id and role_id = p_role_id returning user_id;
    end if;
    delete from public.workspace_roles where id = p_role_id and workspace_id = p_workspace_id;
end
$$;

revoke all on function public.delete_workspace_role(bigint, uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_workspace_role(bigint, uuid, uuid) to service_role;
