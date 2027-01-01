-- `engine_box_disk_latest` sorted half an hour of samples of the whole fleet to keep one per box. It now
-- goes host by host and reads the 5 minutes before the last sample each host sent: a host gone quiet keeps
-- its boxes for 30 minutes as before, and one failed measure still leaves the one before it. Same
-- signature, same grants.
create or replace function public.engine_box_disk_latest()
returns table (host_id uuid, box_name text, sampled_at timestamptz, disk_used_mb integer, disk_total_mb integer)
language sql
stable
security invoker
set search_path = ''
as $$
    select latest.*
    from public.engine_hosts h
    cross join lateral (
        select s.sampled_at
        from public.engine_box_metrics s
        where s.host_id = h.id and s.sampled_at >= now() - interval '30 minutes'
        order by s.sampled_at desc
        limit 1
    ) newest
    cross join lateral (
        select distinct on (m.box_name)
            m.host_id,
            m.box_name,
            m.sampled_at,
            m.disk_used_mb,
            m.disk_total_mb
        from public.engine_box_metrics m
        where m.host_id = h.id
            and m.sampled_at >= newest.sampled_at - interval '5 minutes'
            and m.disk_used_mb is not null
            and m.disk_total_mb > 0
        order by m.box_name, m.sampled_at desc
    ) latest
$$;
