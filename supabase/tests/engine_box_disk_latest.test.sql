-- engine_box_disk_latest (20270101092738_box_disk_latest_by_host): the last disk measure of each box. The
-- function reads the clock, so every sample is placed from `now()`, which stands still in a transaction.
-- Runs with `pnpm exec supabase test db` on the local stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(8);

insert into public.engine_hosts (id, name, public_ip) values
    ('00000000-0000-0000-0000-000000212501', 'ebdl-sending', 'ebdl-1'),
    ('00000000-0000-0000-0000-000000212502', 'ebdl-quiet-10-min', 'ebdl-2'),
    ('00000000-0000-0000-0000-000000212503', 'ebdl-quiet-40-min', 'ebdl-3');

insert into public.engine_box_metrics (host_id, box_name, sampled_at, running, engine_ok, disk_used_mb, disk_total_mb)
select host_id::uuid, box_name, now() - minutes_ago * interval '1 minute', true, true, used, total
from (values
    ('00000000-0000-0000-0000-000000212501', 'box-measured', 2, 100, 1000),
    ('00000000-0000-0000-0000-000000212501', 'box-measured', 1, 200, 1000),
    ('00000000-0000-0000-0000-000000212501', 'box-missed-once', 2, 300, 1000),
    ('00000000-0000-0000-0000-000000212501', 'box-missed-once', 1, null, null),
    ('00000000-0000-0000-0000-000000212501', 'box-never-measured', 1, null, null),
    ('00000000-0000-0000-0000-000000212501', 'box-gone', 8, 400, 1000),
    ('00000000-0000-0000-0000-000000212502', 'box-measured', 11, 500, 1000),
    ('00000000-0000-0000-0000-000000212502', 'box-measured', 10, 600, 1000),
    ('00000000-0000-0000-0000-000000212503', 'box-measured', 40, 700, 1000)
) as samples (host_id, box_name, minutes_ago, used, total);

create temp table latest as
select h.name as host, d.box_name, d.sampled_at, d.disk_used_mb, d.disk_total_mb
from public.engine_box_disk_latest() d join public.engine_hosts h on h.id = d.host_id
where h.name like 'ebdl-%';

select results_eq(
    $$ select box_name, sampled_at, disk_used_mb, disk_total_mb from latest where host = 'ebdl-sending' and box_name = 'box-measured' $$,
    $$ values ('box-measured', now() - interval '1 minute', 200, 1000) $$,
    'a box comes once, with its newest measure'
);
select results_eq(
    $$ select sampled_at, disk_used_mb from latest where box_name = 'box-missed-once' $$,
    $$ values (now() - interval '2 minutes', 300) $$,
    'a measure that failed leaves the one before it'
);
select is_empty(
    $$ select 1 from latest where box_name in ('box-never-measured', 'box-gone') $$,
    'a box never measured is left out, and so is one its host stopped measuring more than 5 minutes ago'
);
select results_eq(
    $$ select box_name, disk_used_mb from latest where host = 'ebdl-quiet-10-min' $$,
    $$ values ('box-measured', 600) $$,
    'a host quiet for 10 minutes keeps the last measure of its boxes'
);
select is_empty($$ select 1 from latest where host = 'ebdl-quiet-40-min' $$, 'a host quiet for more than 30 minutes has none left');

insert into public.engine_hosts (id, name, public_ip)
select ('00000000-0000-0000-0000-0000002125a' || n)::uuid, 'ebdl-full-' || n, 'ebdl-full-' || n from generate_series(1, 6) n;

-- A sample per minute for the 40 boxes of each host, `first` to `last` minutes ago.
create function pg_temp.samples(first integer, last integer) returns void language sql as $$
    insert into public.engine_box_metrics (host_id, box_name, sampled_at, running, engine_ok, disk_used_mb, disk_total_mb)
    select h.id, 'box-' || b, now() - n * interval '1 minute', true, true, 500, 1000
    from generate_series(first, last) n cross join public.engine_hosts h cross join generate_series(1, 40) b
    where h.name like 'ebdl-full-%';
$$;
-- The first call also reads the catalogs: the second one is measured.
create function pg_temp.blocks_read() returns bigint language plpgsql as $$
declare
    plan json;
begin
    for i in 1..2 loop
        explain (analyze, buffers, format json) select * from public.engine_box_disk_latest() into plan;
    end loop;
    return (plan -> 0 -> 'Plan' ->> 'Shared Hit Blocks')::bigint + (plan -> 0 -> 'Plan' ->> 'Shared Read Blocks')::bigint;
end;
$$;
create temp table blocks (minutes integer, read bigint);

-- An index left bloated by deleted samples would make the planner read the whole table instead.
reindex table public.engine_box_metrics;
select pg_temp.samples(31, 330);
select pg_temp.samples(1, 6);
analyze public.engine_hosts;
analyze public.engine_box_metrics;
insert into blocks values (6, pg_temp.blocks_read());
select pg_temp.samples(7, 29);
analyze public.engine_box_metrics;
insert into blocks values (29, pg_temp.blocks_read());

select diag('blocks read: ' || string_agg(minutes || ' minutes of samples, ' || read, '; ' order by minutes)) from blocks;
select cmp_ok(
    (select read from blocks where minutes = 29), '<', (select read * 3 / 2 from blocks where minutes = 6),
    'half an hour of samples does not cost more blocks than the last minutes'
);

select ok(not has_function_privilege('anon', 'public.engine_box_disk_latest()', 'execute'), 'a visitor without an account cannot call it');
select ok(not has_function_privilege('authenticated', 'public.engine_box_disk_latest()', 'execute'), 'nor can a signed-in member');

select * from finish();
rollback;
