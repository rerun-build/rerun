-- Roles made of permissions, the last step of RER-1349: every membership and every invitation names its
-- role, and who reads every access row of a Box is whoever holds `boxes.access`, no longer the legacy
-- admins. `role` stays, written by workspace_role_mirror, for the deployments that still read it while
-- this release rolls out; dropping it is a release of its own (cloud/release-tasks).

-- The mirror fills role_id on every write, so none should be left; one written before it is filled here.
update public.workspace_members set role_id = public.workspace_role_for_legacy(workspace_id, role) where role_id is null;
update public.workspace_invitations set role_id = public.workspace_role_for_legacy(workspace_id, role) where role_id is null;

-- Checked after the before-insert mirror, so a row written with `role` alone still gets its role.
alter table public.workspace_members alter column role_id set not null;
alter table public.workspace_invitations alter column role_id set not null;

alter policy "own rows or admin" on public.space_members
    using (user_id = (select auth.uid()) or public.has_workspace_permission(workspace_id, 'boxes.access'));

-- Only that policy read it.
drop function if exists public.current_admin_workspace_ids();
