-- Who reads which entry of the changelog (migrations 20261209130000 and 20261218164317): the anon key and a signed in
-- account read what the public page shows, never an entry meant for the team of an organization; the
-- service role, through which the console reads, reads them all. Runs with `pnpm exec supabase test db`
-- on the local stack; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(7);

insert into public.changelog_entries (slug, title, body_md, audience, published_at) values
    ('audience-test-rerun', 'For the app', 'Body.', 'rerun', now() - interval '1 day'),
    ('audience-test-white-label', 'For organizations', 'Body.', 'white_label', now() - interval '1 day'),
    ('audience-test-both', 'For both', 'Body.', 'both', now() - interval '1 day'),
    ('audience-test-mobile', 'For the phone', 'Body.', 'mobile', now() - interval '1 day'),
    ('audience-test-draft', 'A draft', 'Body.', 'rerun', null);

create function pg_temp.visible() returns text[] language sql as $$
    select coalesce(array_agg(slug order by slug), '{}') from public.changelog_entries where slug like 'audience-test-%'
$$;

set local role anon;
select is(pg_temp.visible(), array['audience-test-both', 'audience-test-mobile', 'audience-test-rerun'], 'the anon key reads what the public page shows');
select is_empty($$ select 1 from public.changelog_entries where audience = 'white_label' $$, 'and no entry meant for organizations');

reset role;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000c1001', 'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
select is(pg_temp.visible(), array['audience-test-both', 'audience-test-mobile', 'audience-test-rerun'], 'a signed in client of an agency reads the same');
select is_empty($$ select 1 from public.changelog_entries where audience = 'white_label' $$, 'and never what their agency is told');

reset role;
set local role service_role;
select is(pg_temp.visible(), array['audience-test-both', 'audience-test-draft', 'audience-test-mobile', 'audience-test-rerun', 'audience-test-white-label'], 'the service role, through which the console reads, reads them all');

reset role;
select col_not_null('public', 'users', 'organization_changelog_seen_at', 'the console keeps its own cursor of what was read');
select col_not_null('public', 'users', 'mobile_changelog_seen_at', 'and so does the phone');

select * from finish();
rollback;
