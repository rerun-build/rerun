-- Roles made of permissions (migrations 20261217125347_workspace_roles, 20261217183517_workspace_roles_cleanup
-- and 20261217221943_workspace_roles_review): the seeds, the mirror of `role`, has_workspace_permission(),
-- the Box functions, the writes of a Box and the access rows of a Box read through the role. Runs with
-- `pnpm exec supabase test db` on the local stack; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(37);

insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000e001', 'roles-admin@rerun.test'),
    ('00000000-0000-0000-0000-00000000e002', 'roles-member@rerun.test'),
    ('00000000-0000-0000-0000-00000000e003', 'roles-viewer@rerun.test'),
    ('00000000-0000-0000-0000-00000000e004', 'roles-manager@rerun.test');
insert into public.workspaces (id, icon_url, name) values (991001, '', 'Roles test');
insert into public.users (id, workspace_id)
select id, 991001 from auth.users where email like 'roles-%@rerun.test'
on conflict (id) do update set workspace_id = excluded.workspace_id;

-- A new workspace starts with Admin and the four default roles.
select is((select count(*)::int from public.workspace_roles where workspace_id = 991001), 5, 'a new workspace is seeded with five roles');
select is((select count(*)::int from public.workspace_roles where workspace_id = 991001 and kind = 'admin'), 1, 'one Admin role');
select set_eq($$ select default_key from public.workspace_roles where workspace_id = 991001 and kind = 'default' $$, array['manager', 'member', 'viewer', 'billing'], 'the four default roles');
select lives_ok($$ select public.seed_workspace_roles(991001) $$, 'seeding again is harmless');
select is((select count(*)::int from public.workspace_roles where workspace_id = 991001), 5, 'seeding again adds nothing');

-- The legacy `role` picks the role, and the role writes `role` back.
insert into public.workspace_members (user_id, workspace_id, role) values
    ('00000000-0000-0000-0000-00000000e001', 991001, 'admin'),
    ('00000000-0000-0000-0000-00000000e002', 991001, 'member');
insert into public.workspace_members (user_id, workspace_id, role_id)
select '00000000-0000-0000-0000-00000000e003', 991001, id from public.workspace_roles where workspace_id = 991001 and default_key = 'viewer';
insert into public.workspace_members (user_id, workspace_id, role_id)
select '00000000-0000-0000-0000-00000000e004', 991001, id from public.workspace_roles where workspace_id = 991001 and default_key = 'manager';

select is((select r.kind from public.workspace_members wm join public.workspace_roles r on r.id = wm.role_id where wm.user_id = '00000000-0000-0000-0000-00000000e001'), 'admin', 'role admin is the Admin role');
select is((select r.default_key from public.workspace_members wm join public.workspace_roles r on r.id = wm.role_id where wm.user_id = '00000000-0000-0000-0000-00000000e002'), 'member', 'role member is the Member role');
select is((select role::text from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000e003'), 'member', 'a Viewer reads as member in the legacy column');
update public.workspace_members set role = 'admin' where user_id = '00000000-0000-0000-0000-00000000e002';
select is((select r.kind from public.workspace_members wm join public.workspace_roles r on r.id = wm.role_id where wm.user_id = '00000000-0000-0000-0000-00000000e002'), 'admin', 'promoting through `role` moves role_id');
update public.workspace_members set role_id = (select id from public.workspace_roles where workspace_id = 991001 and default_key = 'member') where user_id = '00000000-0000-0000-0000-00000000e002';
select is((select role::text from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000e002'), 'member', 'setting role_id writes `role` back');

insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-0000000f0001', 991001, 'Open', 0, 0, 3, 3, 'workspace'),
    ('00000000-0000-0000-0000-0000000f0002', 991001, 'Closed', 4, 0, 7, 3, 'restricted');
insert into public.space_members (space_id, user_id, workspace_id, access) values
    ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-00000000e003', 991001, 'manage'),
    ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-00000000e002', 991001, 'manage');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000f1001', 991001, '00000000-0000-0000-0000-0000000f0001', 'open-agent', 1, 1),
    ('00000000-0000-0000-0000-0000000f1002', 991001, '00000000-0000-0000-0000-0000000f0002', 'closed-agent', 1, 1);

select col_not_null('public', 'workspace_members', 'role_id', 'every membership names its role');
select col_not_null('public', 'workspace_invitations', 'role_id', 'every invitation names its role');
select hasnt_function('public', 'current_admin_workspace_ids', 'the legacy admins are read nowhere any more');

create function pg_temp.act_as(uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

select pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
select ok(public.has_workspace_permission(991001, 'members.roles'), 'Admin holds every permission');
select ok(public.has_workspace_permission(991001, 'some.futurePermission'), 'Admin holds a permission added later');
select set_eq($$ select * from public.manageable_space_ids() $$, array['00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-0000000f0002']::uuid[], 'Admin manages every Box');

select pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
select ok(public.has_workspace_permission(991001, 'coworkers.edit'), 'Member may configure coworkers');
select ok(not public.has_workspace_permission(991001, 'members.roles'), 'Member does not write roles');
select set_eq($$ select * from public.visible_space_ids() $$, array['00000000-0000-0000-0000-0000000f0001']::uuid[], 'Member sees the open Box only');
select set_eq($$ select * from public.manageable_space_ids() $$, array['00000000-0000-0000-0000-0000000f0001']::uuid[], 'Member manages the Box it is named manage on');
select is((select count(*)::int from public.space_members where workspace_id = 991001), 1, 'Member reads only its own access rows');

select pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
select set_eq($$ select * from public.visible_space_ids() $$, array['00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-0000000f0002']::uuid[], 'a Viewer named on a Box sees it');
select results_eq($$ with moved as (update public.spaces set name = 'Renamed' where id = '00000000-0000-0000-0000-0000000f0002' returning 1) select count(*)::int from moved $$, $$ values (0) $$, 'a Viewer named manage does not arrange the Box: the role is a ceiling');
select results_eq($$ with renamed as (update public.agents set name = 'renamed' where id = '00000000-0000-0000-0000-0000000f1002' returning 1) select count(*)::int from renamed $$, $$ values (0) $$, 'a Viewer named manage does not configure its coworkers');
select is((select count(*)::int from public.permitted_workspace_ids('coworkers.edit')), 0, 'a Viewer holds no coworkers.edit anywhere');
select is((select count(*)::int from public.workspace_roles where workspace_id = 991001), 5, 'every member reads the roles of the workspace');
select is((select count(*)::int from public.space_members where workspace_id = 991001), 1, 'a Viewer reads only its own access rows');

select pg_temp.act_as('00000000-0000-0000-0000-00000000e004');
select set_eq($$ select * from public.visible_agent_ids() $$, array['00000000-0000-0000-0000-0000000f1001', '00000000-0000-0000-0000-0000000f1002']::uuid[], 'Manager sees every coworker');
select set_eq($$ select * from public.manageable_space_ids() $$, array['00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-0000000f0002']::uuid[], 'Manager manages every Box');
select is((select count(*)::int from public.space_members where workspace_id = 991001), 2, 'Manager, who decides who reaches a Box, reads every access row');

select results_eq($$ with moved as (update public.spaces set name = 'Moved' where id = '00000000-0000-0000-0000-0000000f0002' returning 1) select count(*)::int from moved $$, $$ values (1) $$, 'Manager arranges every Box');

select pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
select throws_ok($$ insert into public.workspace_roles (workspace_id, kind, name) values (991001, 'custom', 'Mine') $$, '42501', null, 'nobody writes a role from the browser');

-- The columns the browser may write (20260812121424_column_level_grants).
select throws_ok($$ insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end) values ('00000000-0000-0000-0000-0000000f0009', 991001, 'Viewer Box', 20, 20, 24, 24) $$, '42501', null, 'a Viewer creates no Box from the browser');
select pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
select lives_ok($$ insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end) values ('00000000-0000-0000-0000-0000000f0008', 991001, 'Member Box', 30, 30, 34, 34) $$, 'Member creates a Box');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000e001', 'role', 'authenticated', 'aal', 'aal1', 'app_metadata', json_build_object('two_step', 'true'))::text, true);
select ok(not public.has_workspace_permission(991001, 'members.roles'), 'a session that owes its second step holds nothing');

reset role;

-- Deleting a role moves who holds it, in one step, and answers who moved.
insert into public.workspace_roles (id, workspace_id, kind, name, permissions) values ('00000000-0000-0000-0000-0000000fa001', 991001, 'custom', 'Doomed', array['brain.read']);
update public.workspace_members set role_id = '00000000-0000-0000-0000-0000000fa001' where user_id = '00000000-0000-0000-0000-00000000e003';
select results_eq(
    $$ select * from public.delete_workspace_role(991001, '00000000-0000-0000-0000-0000000fa001', (select id from public.workspace_roles where workspace_id = 991001 and default_key = 'viewer')) $$,
    array['00000000-0000-0000-0000-00000000e003']::uuid[],
    'deleting a role answers the members it moved'
);
select is((select count(*)::int from public.workspace_roles where id = '00000000-0000-0000-0000-0000000fa001'), 0, 'the role is gone');

select * from finish();
rollback;
