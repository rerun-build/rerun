-- engine_host_metric_series (20261231084711_host_metric_series_by_host): the load curves of the hosts, one
-- row per host. Every sample sits in 2031, after whatever the local database holds.
-- Runs with `pnpm exec supabase test db` on the local stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;
set local timezone to 'UTC';

select plan(5);

insert into public.engine_hosts (id, name, public_ip) values
    ('00000000-0000-0000-0000-000000205801', 'ehms-busy', 'ehms-1'),
    ('00000000-0000-0000-0000-000000205802', 'ehms-second', 'ehms-2'),
    ('00000000-0000-0000-0000-000000205803', 'ehms-silent', 'ehms-3');

insert into public.engine_host_metrics (
    host_id, sampled_at, cpu_pct, load1, load5, load15, cores, mem_total_mb, mem_available_mb, arc_mb, swap_total_mb, swap_used_mb,
    psi_cpu, psi_mem, psi_io, disk_total_gb, disk_used_gb, net_rx_bps, net_tx_bps, boxes_running, boxes_total, active_runs
) values
    ('00000000-0000-0000-0000-000000205801', '2031-06-04T10:20:00Z', null, 1, 1, 1, 8, 1000, 900, null, 500, 0, null, null, null, null, null, null, null, 5, 6, 0),
    ('00000000-0000-0000-0000-000000205801', '2031-06-04T10:14:59Z', 30, 3, 1, 1, 8, 1000, 400, 300, 500, 30, 3, 1, 4, 100, 60, 3000, 4000, 6, 6, 4),
    ('00000000-0000-0000-0000-000000205801', '2031-06-04T10:00:00Z', 10, 1, 1, 1, 8, 1000, 600, 100, 500, 10, 1, 0, 2, 100, 40, 1000, 2000, 5, 6, 2),
    ('00000000-0000-0000-0000-000000205801', '2031-06-04T09:59:59Z', 99, 99, 1, 1, 8, 1000, 1, 1, 500, 500, 99, 99, 99, 100, 99, 9, 9, 1, 6, 99),
    ('00000000-0000-0000-0000-000000205802', '2031-06-04T10:05:00Z', 50, 2, 1, 1, 16, 2000, 500, 200, 500, 5, 1, 1, 1, 200, 50, 100, 200, 7, 7, 1),
    ('00000000-0000-0000-0000-000000205803', '2031-06-04T09:00:00Z', 50, 2, 1, 1, 16, 2000, 500, 200, 500, 5, 1, 1, 1, 200, 50, 100, 200, 7, 7, 1);

create temp table series as
select * from public.engine_host_metric_series('2031-06-04T10:00:00Z', '15 minutes');

select is(
    (select points from series where host_id = '00000000-0000-0000-0000-000000205801'),
    '[
        {"t": "2031-06-04T10:00:00+00:00", "cpuPct": 20, "cpuPctMax": 30, "load1": 2, "load1Max": 3, "cores": 8, "memTotalMb": 1000, "memUsedMb": 500, "arcMb": 200, "swapUsedMb": 20,
         "psiCpu": 2, "psiMem": 0.5, "psiIo": 3, "diskUsedPct": 50, "netRxBps": 2000, "netTxBps": 3000, "boxesRunning": 5.5, "activeRuns": 4},
        {"t": "2031-06-04T10:15:00+00:00", "cpuPct": null, "cpuPctMax": null, "load1": 1, "load1Max": 1, "cores": 8, "memTotalMb": 1000, "memUsedMb": 100, "arcMb": null, "swapUsedMb": 0,
         "psiCpu": null, "psiMem": null, "psiIo": null, "diskUsedPct": null, "netRxBps": null, "netTxBps": null, "boxesRunning": 5, "activeRuns": 0}
    ]'::jsonb,
    'one point per bucket, oldest first: the averages, the peaks, and nothing from before the start'
);
select results_eq(
    $$ select host_id, jsonb_array_length(points) from series order by host_id $$,
    $$ values ('00000000-0000-0000-0000-000000205801'::uuid, 2), ('00000000-0000-0000-0000-000000205802', 1) $$,
    'one row per host, none for a host without a sample in the period'
);

insert into public.engine_hosts (id, name, public_ip)
select ('00000000-0000-0000-0000-0000002058a' || n)::uuid, 'ehms-long-' || n, 'ehms-long-' || n from generate_series(1, 6) n;

-- A sample per minute and per host, `first` to `last` minutes before the 1st of July 2031.
create function pg_temp.samples(first integer, last integer) returns void language sql as $$
    insert into public.engine_host_metrics (host_id, sampled_at, load1, load5, load15, cores, mem_total_mb, mem_available_mb, swap_total_mb, swap_used_mb, boxes_running, boxes_total, active_runs)
    select h.id, timestamptz '2031-07-01T00:00:00Z' - n * interval '1 minute', 1, 1, 1, 8, 1000, 500, 0, 0, 5, 5, 0
    from generate_series(first, last) n cross join public.engine_hosts h
    where h.name like 'ehms-long-%';
$$;
-- The first call also reads the catalogs: the second one is measured.
create function pg_temp.last_hour_blocks() returns bigint language plpgsql as $$
declare
    plan json;
begin
    for i in 1..2 loop
        explain (analyze, buffers, format json) select * from public.engine_host_metric_series('2031-06-30T23:00:00Z', '1 minute') into plan;
    end loop;
    return (plan -> 0 -> 'Plan' ->> 'Shared Hit Blocks')::bigint + (plan -> 0 -> 'Plan' ->> 'Shared Read Blocks')::bigint;
end;
$$;
create temp table blocks (minutes integer, read bigint);

-- An index left bloated by deleted samples would make the planner read the whole table instead.
reindex table public.engine_host_metrics;
select pg_temp.samples(1, 2000);
analyze public.engine_hosts;
analyze public.engine_host_metrics;
insert into blocks values (2000, pg_temp.last_hour_blocks());
select pg_temp.samples(2001, 8000);
analyze public.engine_host_metrics;
insert into blocks values (8000, pg_temp.last_hour_blocks());

select diag('blocks read for the last hour: ' || string_agg(minutes || ' minutes kept, ' || read, '; ' order by minutes)) from blocks;
select cmp_ok(
    (select read from blocks where minutes = 8000), '<', (select read * 3 / 2 from blocks where minutes = 2000),
    'four times the history does not make the last hour cost more blocks'
);

select ok(not has_function_privilege('anon', 'public.engine_host_metric_series(timestamptz, interval)', 'execute'), 'a visitor without an account cannot call it');
select ok(not has_function_privilege('authenticated', 'public.engine_host_metric_series(timestamptz, interval)', 'execute'), 'nor can a signed-in member');

select * from finish();
rollback;
