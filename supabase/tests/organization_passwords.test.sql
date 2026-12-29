-- The passwords an organization lets its clients set: erased one by one, or all of them when the
-- organization turns password sign-in off, never those of another organization nor the ones an admin
-- gave. Runs with `pnpm exec supabase test db` on the local stack; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(16);

insert into public.organizations (id, name, slug, password_sign_in) values
    ('00000000-0000-0000-0000-0000000f1001', 'Fjord', 'fjord-passwords', true),
    ('00000000-0000-0000-0000-0000000f1002', 'Havre', 'havre-passwords', true);

insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data) values
    ('00000000-0000-0000-0000-0000000fa001', 'one@fjord.test', 'hash', now(), '{"provider": "email", "password_sign_in": true, "password_organization_id": "00000000-0000-0000-0000-0000000f1001", "password_set_at": "2026-12-29T12:00:00Z"}'),
    ('00000000-0000-0000-0000-0000000fa002', 'two@fjord.test', 'hash', now(), '{"provider": "email", "password_sign_in": true, "password_organization_id": "00000000-0000-0000-0000-0000000f1001"}'),
    ('00000000-0000-0000-0000-0000000fa003', 'one@havre.test', 'hash', now(), '{"provider": "email", "password_sign_in": true, "password_organization_id": "00000000-0000-0000-0000-0000000f1002"}'),
    ('00000000-0000-0000-0000-0000000fa004', 'reviewer@rerun.test', 'hash', now(), '{"provider": "email", "password_sign_in": true}');

select is(
    public.erase_organization_passwords('00000000-0000-0000-0000-0000000f1001', '00000000-0000-0000-0000-0000000fa001'),
    1,
    'erasing one account touches that account alone'
);
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa001'), '', 'its password is gone');
select is(
    (select raw_app_meta_data from auth.users where id = '00000000-0000-0000-0000-0000000fa001'),
    '{"provider": "email", "password_sign_in": false}'::jsonb,
    'its flags say it has none'
);
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa002'), 'hash', 'the other client keeps theirs');

update public.organizations set name = 'Fjord studio' where id = '00000000-0000-0000-0000-0000000f1001';
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa002'), 'hash', 'another change of the organization erases nothing');

update public.organizations set password_sign_in = false where id = '00000000-0000-0000-0000-0000000f1001';
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa002'), '', 'turning password sign-in off erases its clients'' passwords');
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa003'), 'hash', 'another organization''s clients keep theirs');
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa004'), 'hash', 'a password an admin gave is left alone');

-- A client of Havre who starts working beyond it loses the password at once.
insert into public.workspaces (id, icon_url, name, organization_id, plan) values
    (990501, '', 'Havre client', '00000000-0000-0000-0000-0000000f1002', 'base'),
    (990502, '', 'Opened for one', null, 'base'),
    (990503, '', 'Opened for two', null, 'base'),
    (990504, '', 'Fjord client', '00000000-0000-0000-0000-0000000f1001', 'base');

insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data) values
    ('00000000-0000-0000-0000-0000000fa005', 'five@havre.test', 'hash', now(), '{"provider": "email", "password_sign_in": true, "password_organization_id": "00000000-0000-0000-0000-0000000f1002"}'),
    ('00000000-0000-0000-0000-0000000fa006', 'six@havre.test', 'hash', now(), '{"provider": "email", "password_sign_in": true, "password_organization_id": "00000000-0000-0000-0000-0000000f1002"}'),
    ('00000000-0000-0000-0000-0000000fa007', 'seven@havre.test', 'hash', now(), '{"provider": "email", "password_sign_in": true, "password_organization_id": "00000000-0000-0000-0000-0000000f1002"}');
insert into public.users (id, workspace_id) select id, 990501 from auth.users where email like '%@havre.test' on conflict (id) do nothing;

insert into public.workspace_members (user_id, workspace_id) values
    ('00000000-0000-0000-0000-0000000fa005', 990501),
    ('00000000-0000-0000-0000-0000000fa005', 990502),
    ('00000000-0000-0000-0000-0000000fa006', 990501),
    ('00000000-0000-0000-0000-0000000fa006', 990503),
    ('00000000-0000-0000-0000-0000000fa007', 990501);
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa005'), 'hash', 'a workspace of Rerun''s opened for the account and never used erases nothing');
select is(public.reaches_beyond_organization('00000000-0000-0000-0000-0000000fa005', '00000000-0000-0000-0000-0000000f1002'), false, 'such an account works in its organization alone');

update public.workspaces set rerun_topup_micros = 5000 where id = 990501;
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa006'), 'hash', 'the credit of the organization''s own workspace erases nothing');

insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end) values ('00000000-0000-0000-0000-0000000f5001', 990502, 'Default', 0, 0, 3, 3);
insert into public.agents (name, workspace_id, kind, space_id) values ('Scout', 990502, 'coworker', '00000000-0000-0000-0000-0000000f5001');
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa005'), '', 'a coworker in a workspace of Rerun''s erases it');

update public.workspaces set plan = 'pro' where id = 990503;
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa006'), '', 'a plan on a workspace of Rerun''s erases it');

insert into public.workspace_members (user_id, workspace_id) values ('00000000-0000-0000-0000-0000000fa007', 990504);
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa007'), '', 'joining another organization''s workspace erases it');
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa003'), 'hash', 'the other clients of Havre keep theirs');

-- An organization that goes leaves no password behind.
insert into public.organizations (id, name, slug, password_sign_in) values ('00000000-0000-0000-0000-0000000f1003', 'Gone', 'gone-passwords', true);
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"password_organization_id": "00000000-0000-0000-0000-0000000f1003"}' where id = '00000000-0000-0000-0000-0000000fa003';
delete from public.organizations where id = '00000000-0000-0000-0000-0000000f1003';
select is((select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000fa003'), '', 'deleting the organization erases its clients'' passwords');

select * from finish();
rollback;
