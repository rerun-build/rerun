-- `engine_host_metric_series` filtered on `sampled_at` alone while the only index of the table is
-- `(host_id, sampled_at)`: an hour of curves walked the whole index, 90 days of every host. It now goes
-- host by host, so that index leads straight to the period. Same signature, same rows, same grants.
create or replace function public.engine_host_metric_series(p_from timestamptz, p_bucket interval)
returns table (host_id uuid, points jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
    with buckets as (
        select h.id as host_id, s.*
        from public.engine_hosts h
        cross join lateral (
            select
                date_bin(p_bucket, m.sampled_at, timestamptz '2000-01-01') as t,
                avg(m.cpu_pct) as cpu_pct,
                max(m.cpu_pct) as cpu_pct_max,
                avg(m.load1) as load1,
                max(m.load1) as load1_max,
                max(m.cores) as cores,
                max(m.mem_total_mb) as mem_total_mb,
                avg(m.mem_total_mb - m.mem_available_mb) as mem_used_mb,
                avg(m.arc_mb) as arc_mb,
                avg(m.swap_used_mb) as swap_used_mb,
                avg(m.psi_cpu) as psi_cpu,
                avg(m.psi_mem) as psi_mem,
                avg(m.psi_io) as psi_io,
                avg(100 * m.disk_used_gb / nullif(m.disk_total_gb, 0)) as disk_used_pct,
                avg(m.net_rx_bps) as net_rx_bps,
                avg(m.net_tx_bps) as net_tx_bps,
                avg(m.boxes_running) as boxes_running,
                max(m.active_runs) as active_runs
            from public.engine_host_metrics m
            where m.host_id = h.id and m.sampled_at >= p_from
            group by t
        ) s
    )
    select
        b.host_id,
        jsonb_agg(
            jsonb_build_object(
                't', b.t,
                'cpuPct', round(b.cpu_pct::numeric, 1),
                'cpuPctMax', round(b.cpu_pct_max::numeric, 1),
                'load1', round(b.load1::numeric, 2),
                'load1Max', round(b.load1_max::numeric, 2),
                'cores', b.cores,
                'memTotalMb', b.mem_total_mb,
                'memUsedMb', round(b.mem_used_mb),
                'arcMb', round(b.arc_mb),
                'swapUsedMb', round(b.swap_used_mb),
                'psiCpu', round(b.psi_cpu::numeric, 2),
                'psiMem', round(b.psi_mem::numeric, 2),
                'psiIo', round(b.psi_io::numeric, 2),
                'diskUsedPct', round(b.disk_used_pct::numeric, 1),
                'netRxBps', round(b.net_rx_bps),
                'netTxBps', round(b.net_tx_bps),
                'boxesRunning', round(b.boxes_running::numeric, 1),
                'activeRuns', b.active_runs
            )
            order by b.t
        )
    from buckets b
    group by b.host_id
$$;
