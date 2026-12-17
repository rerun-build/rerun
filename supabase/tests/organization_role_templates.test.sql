-- An organization's roles (migration 20261217161942_organization_role_templates): out of reach of every
-- signed-in person, one pushed row per workspace, gone with their template. Runs with
-- `pnpm exec supabase test db` on the local stack; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(7);

insert into public.organizations (id, name, slug) values ('00000000-0000-0000-0000-0000000e7001', 'Fjord', 'fjord-roles');
insert into public.workspaces (id, icon_url, name, organization_id) values (991701, '', 'Fjord client', '00000000-0000-0000-0000-0000000e7001');
insert into public.organization_role_templates (id, organization_id, name, permissions) values
    ('00000000-0000-0000-0000-0000000e7101', '00000000-0000-0000-0000-0000000e7001', 'Agency support', array['brain.read']);

insert into public.workspace_roles (workspace_id, kind, name, permissions, template_id)
values (991701, 'organization', 'Agency support', array['brain.read'], '00000000-0000-0000-0000-0000000e7101');
select throws_ok(
    $$ insert into public.workspace_roles (workspace_id, kind, name, template_id) values (991701, 'organization', 'Twice', '00000000-0000-0000-0000-0000000e7101') $$,
    '23505', null, 'a template is pushed once per workspace');

select lives_ok(
    $$ insert into public.workspace_roles (workspace_id, kind, name, permissions, template_id)
       values (991701, 'organization', 'Agency support', array['brain.read', 'brain.edit'], '00000000-0000-0000-0000-0000000e7101')
       on conflict (workspace_id, template_id) do update set permissions = excluded.permissions $$,
    'pushing again rewrites the row');
select is((select permissions from public.workspace_roles where template_id = '00000000-0000-0000-0000-0000000e7101'), array['brain.read', 'brain.edit'], 'the row holds the new permissions');

select throws_ok(
    $$ insert into public.organization_role_templates (organization_id, name, reach) values ('00000000-0000-0000-0000-0000000e7001', 'Odd', 'internal') $$,
    '23514', null, 'a reach is all or chosen');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000e701', 'role', 'authenticated')::text, true);
select throws_ok($$ select count(*) from public.organization_role_templates $$, '42501', null, 'a signed-in person reads no template');
reset role;

delete from public.organization_role_templates where id = '00000000-0000-0000-0000-0000000e7101';
select is((select count(*)::int from public.workspace_roles where template_id = '00000000-0000-0000-0000-0000000e7101'), 0, 'deleting a template takes its pushed rows');
select is((select count(*)::int from public.workspace_roles where workspace_id = 991701), 5, 'the seeded roles stay');

select * from finish();
rollback;
