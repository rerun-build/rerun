-- An API key goes with the account of the member who created it (migration
-- 20261230140000_api_keys_follow_their_author). Runs with `pnpm exec supabase test db` on the local
-- stack; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(9);

insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000e001', 'key-author@rerun.test'),
    ('00000000-0000-0000-0000-00000000e002', 'key-former@rerun.test'),
    ('00000000-0000-0000-0000-00000000e003', 'key-staying@rerun.test');
insert into public.workspaces (id, icon_url, name) values (990201, '', 'API keys test');
insert into public.users (id, workspace_id)
select id, 990201 from auth.users where email like 'key-%@rerun.test'
on conflict (id) do update set workspace_id = excluded.workspace_id;
insert into public.workspace_members (user_id, workspace_id, role) values
    ('00000000-0000-0000-0000-00000000e001', 990201, 'member'),
    ('00000000-0000-0000-0000-00000000e002', 990201, 'member'),
    ('00000000-0000-0000-0000-00000000e003', 990201, 'admin');
insert into public.api_keys (workspace_id, name, key_prefix, key_hash, created_by, created_by_user_id) values
    (990201, 'author', 'rk_author', 'hash-author', 'key-author@rerun.test', '00000000-0000-0000-0000-00000000e001'),
    (990201, 'former', 'rk_former', 'hash-former', 'key-former@rerun.test', '00000000-0000-0000-0000-00000000e002'),
    (990201, 'staying', 'rk_staying', 'hash-staying', 'key-staying@rerun.test', '00000000-0000-0000-0000-00000000e003'),
    (990201, 'workspace', 'rk_workspace', 'hash-workspace', 'team@rerun.test', null);

-- The keys the hub would still answer: it looks a key up by its hash and refuses a revoked one.
create function pg_temp.opens(hash text) returns boolean language sql as $$
    select exists (select 1 from public.api_keys where key_hash = hash and revoked_at is null);
$$;

delete from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000e002';
select is(
    (select created_by_user_id from public.api_keys where key_hash = 'hash-former'),
    '00000000-0000-0000-0000-00000000e002'::uuid,
    'leaving a workspace leaves the key and its author as they are'
);

delete from auth.users where id = '00000000-0000-0000-0000-00000000e001';
select ok(not pg_temp.opens('hash-author'), 'a key goes with the account that created it');

delete from auth.users where id = '00000000-0000-0000-0000-00000000e002';
select ok(not pg_temp.opens('hash-former'), 'a key goes with its account when the member had already left the workspace');

select ok(pg_temp.opens('hash-staying'), 'the key of another member still opens the workspace');
select is(
    (select created_by_user_id from public.api_keys where key_hash = 'hash-staying'),
    '00000000-0000-0000-0000-00000000e003'::uuid,
    'the key of another member keeps its author'
);
select ok(pg_temp.opens('hash-workspace'), 'a key made for the workspace itself is left alone');

-- What the migration does of the keys that were already there: its own statements, as the CLI recorded
-- them when it applied it, run again on one key of each kind.
insert into auth.users (id, email, created_at) values
    ('00000000-0000-0000-0000-00000000e004', 'key-team@rerun.test', '2026-10-01'),
    ('00000000-0000-0000-0000-00000000e005', 'key-reused@rerun.test', '2026-12-15'),
    ('00000000-0000-0000-0000-00000000e006', 'key-deleted@rerun.test', '2026-10-01');
insert into public.users (id, workspace_id)
select id, 990201 from auth.users where id = '00000000-0000-0000-0000-00000000e006'
on conflict (id) do nothing;
update public.users set deleted_at = '2026-12-10' where id = '00000000-0000-0000-0000-00000000e006';
insert into public.api_keys (workspace_id, name, key_prefix, key_hash, created_by, created_by_user_id, created_at) values
    (990201, 'orphan', 'rk_orphan', 'past-orphan', 'key-gone@rerun.test', null, '2026-12-01'),
    (990201, 'reused', 'rk_reused', 'past-reused', 'Key-Reused@rerun.test', null, '2026-12-01'),
    (990201, 'deleted', 'rk_deleted', 'past-deleted', 'key-deleted@rerun.test', '00000000-0000-0000-0000-00000000e006', '2026-12-01'),
    (990201, 'back office', 'rk_team', 'past-team', 'Key-Team@rerun.test', null, '2026-12-01'),
    (990201, 'no label', 'rk_nolabel', 'past-nolabel', null, null, '2026-12-01'),
    (990201, 'legacy', 'rk_legacy', 'past-legacy', 'key-gone@rerun.test', null, '2026-10-01'),
    (990201, 'member', 'rk_member', 'past-member', 'key-staying@rerun.test', '00000000-0000-0000-0000-00000000e003', '2026-12-01');

create function pg_temp.catch_up() returns integer language plpgsql as $$
declare
    statement text;
    ran integer := 0;
begin
    for statement in
        select unnest(statements) from supabase_migrations.schema_migrations where version = '20261230140000'
    loop
        continue when statement not like '%update public.api_keys%';
        execute statement;
        ran := ran + 1;
    end loop;
    return ran;
end;
$$;
select is(pg_temp.catch_up(), 2, 'the migration revokes the keys that lost their author, and those of a deleted account');
select is(
    array(select key_hash from public.api_keys where key_hash like 'past-%' and revoked_at is not null order by key_hash collate "C"),
    array['past-deleted', 'past-orphan', 'past-reused'],
    'an address taken again later does not keep a key alive, and the keys of the team, of before authors and of a member stay'
);

-- A table that holds the hash of a secret and forgets its author when the account goes: what reads it
-- must refuse a row without an author, or give that author no right. A new one is added here only once
-- that is settled; otherwise its rows go with the account (`on delete cascade`).
select is(
    array(
        select distinct class.relname::text collate "C"
        from pg_constraint fk
        join pg_class class on class.oid = fk.conrelid
        where fk.contype = 'f' and fk.confdeltype = 'n'
          and fk.confrelid in ('auth.users'::regclass, 'public.users'::regclass)
          and class.relnamespace = 'public'::regnamespace
          and exists (select 1 from pg_attribute where attrelid = class.oid and not attisdropped and attname like '%\_hash')
        order by 1
    ),
    array['engine_pairing_tokens', 'organization_api_keys', 'remote_computers'],
    'every table of secrets says what becomes of a secret whose author is gone'
);

select * from finish();
rollback;
