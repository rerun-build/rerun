-- An engine before RER-1393 sent the path as the coworker wrote it, absolute or `./…`, and the hub kept
-- it that way: a newer engine sends it relative to the coworker's folder, so a republish would miss
-- its link and open a new one. Same rule as `workspaceRelativePath` of apps/ui/lib/services/publish.ts.
-- When two rows end on the same path, the most recent takes it; a row whose path is already taken stays.
with candidates as (
    select
        id,
        agent_id,
        source_scope,
        updated_at,
        coalesce(nullif(regexp_replace(regexp_replace(source_path, '^/.*?/agents/[^/]+/workspace(/|$)', ''), '^(\./)+', ''), ''), '.') as relative_path
    from public.published_files
    where source_path like '/%' or source_path like './%'
),
ranked as (
    select c.*, row_number() over (partition by c.agent_id, c.source_scope, c.relative_path order by c.updated_at desc, c.id) as rank
    from candidates c
)
update public.published_files as p
set source_path = r.relative_path
from ranked r
where p.id = r.id
    and r.rank = 1
    and r.relative_path <> p.source_path
    and not exists (
        select 1
        from public.published_files o
        where o.agent_id = r.agent_id and o.source_scope = r.source_scope and o.source_path = r.relative_path
    );
